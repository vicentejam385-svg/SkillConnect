<?php
// backend/middleware/jwt.php
// Tip: change JWT_SECRET to a long random value only you know (40+ characters).
// Changing it signs everyone out once, which is fine.
define('JWT_SECRET', 'skillconnect_secret_2026');
define('JWT_EXPIRY', 60 * 60 * 8); // 8 hours

function base64UrlEncode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): string {
    return base64_decode(strtr($data, '-_', '+/'));
}

// ── One active sign-in per account ─────────────────────────────
// Every sign-in gets a new code (users.session_id) that is put in the token as "sid".
// A token whose sid is not the newest one is refused ("session_replaced"),
// so the older device is signed out.

/** Current session code of a user (null if none yet). */
function jwtCurrentSession(int $userId): ?string {
    require_once __DIR__ . '/../config/db.php';
    try {
        $st = getDB()->prepare("SELECT session_id FROM users WHERE id = ?");
        $st->execute([$userId]);
        $v = $st->fetchColumn();
        return $v === false || $v === null || $v === '' ? null : (string)$v;
    } catch (PDOException $e) {
        error_log('[SkillConnect] jwtCurrentSession: ' . $e->getMessage());
        return null;
    }
}

/** Start a new session for this user (signs out every other device). Returns the new code. */
function jwtStartSession(int $userId): string {
    require_once __DIR__ . '/../config/db.php';
    $sid = bin2hex(random_bytes(16));
    getDB()->prepare("UPDATE users SET session_id = ? WHERE id = ?")->execute([$sid, $userId]);
    return $sid;
}

function jwtCreate(array $payload): string {
    // Tokens made outside the login (e.g. "switch to admin access") keep the current session
    if (!isset($payload['sid']) && !empty($payload['sub'])) {
        $payload['sid'] = jwtCurrentSession((int)$payload['sub']);
    }
    $header  = base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $payload['iat'] = time();
    $payload['exp'] = time() + JWT_EXPIRY;
    $body    = base64UrlEncode(json_encode($payload));
    $sig     = base64UrlEncode(hash_hmac('sha256', "$header.$body", JWT_SECRET, true));
    return "$header.$body.$sig";
}

function jwtVerify(string $token): ?array {
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;

    [$header, $body, $sig] = $parts;
    $expected = base64UrlEncode(hash_hmac('sha256', "$header.$body", JWT_SECRET, true));

    if (!hash_equals($expected, $sig)) return null;

    $payload = json_decode(base64UrlDecode($body), true);
    if (!is_array($payload) || !isset($payload['exp']) || $payload['exp'] < time()) return null;

    return $payload;
}

function requireAdminAccess(): array {
    $auth = requireAuth();
    $role = $auth['role'] ?? '';

    if (in_array($role, ['admin', 'super_admin', 'superadmin'], true)) {
        return $auth;
    }

    if ($role === 'worker') {
        require_once __DIR__ . '/../config/db.php';
        $pdo  = getDB();
        $stmt = $pdo->prepare("SELECT role FROM roles WHERE user_id = ? AND role = 'admin/worker' LIMIT 1");
        $stmt->execute([$auth['sub']]);
        if ($stmt->fetch()) {
            return $auth;
        }
    }

    header('Content-Type: application/json');
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Admin access required.']);
    exit;
}

function isAdminUser(array $auth): bool {
    $role = $auth['role'] ?? '';
    if (in_array($role, ['admin', 'super_admin', 'superadmin'], true)) return true;
    if ($role === 'worker') {
        require_once __DIR__ . '/../config/db.php';
        $pdo  = getDB();
        $stmt = $pdo->prepare("SELECT 1 FROM roles WHERE user_id = ? AND role = 'admin/worker' LIMIT 1");
        $stmt->execute([$auth['sub'] ?? 0]);
        return (bool)$stmt->fetch();
    }
    return false;
}

function requireAuth(): array {
    $authHeader = $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? (function_exists('apache_request_headers') ? (apache_request_headers()['Authorization'] ?? '') : '')
        ?? '';

    if (!str_starts_with($authHeader, 'Bearer ')) {
        header('Content-Type: application/json');
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Missing or invalid token.']);
        exit;
    }

    $token   = substr($authHeader, 7);
    $payload = jwtVerify($token);

    if (!$payload) {
        header('Content-Type: application/json');
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Token expired or invalid.']);
        exit;
    }

    // One active sign-in per account: refuse tokens from an older sign-in
    $current = jwtCurrentSession((int)($payload['sub'] ?? 0));
    if ($current !== null && !hash_equals($current, (string)($payload['sid'] ?? ''))) {
        header('Content-Type: application/json');
        http_response_code(401);
        echo json_encode([
            'success' => false,
            'code'    => 'session_replaced',
            'error'   => 'Your account was signed in on another device.',
        ]);
        exit;
    }

    return $payload;
}