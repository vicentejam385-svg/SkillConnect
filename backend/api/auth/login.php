<?php
// api/auth/login.php — Unified login for skillconnect_new_db
// One users table (superadmin / admin / worker / client) + roles table for admin access.
// Brute-force protection: per browser + account (see RATE LIMIT below).
// One active sign-in per account: a new sign-in signs out the older device (middleware/jwt.php).

require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

// ══════════════════════════════════════════════════════════════
// RATE LIMIT — per BROWSER (not per IP address alone)
// The browser is recognized on the server by its details (browser type + version,
// language and network), so the lock stays after a refresh, in a private /
// incognito window, or after clearing the browser's data.
// 5 wrong passwords for an account = THIS BROWSER can't sign in to ANY account
// for 15 minutes. Other phones/computers are not affected (device signature, helpers/browser-lock.php).
// Username and email share one counter (key = user:<id>).
// Saved in the login_attempts table (sql/12_login_attempts.sql).
// The login page asks api/auth/lock-status.php on load, so the form stays frozen.
// ══════════════════════════════════════════════════════════════
define('MAX_ATTEMPTS',     5);
define('LOCKOUT_SECONDS',  15 * 60); // 15 minutes

function rlKey(?array $row, string $credential): string {
    return $row ? 'user:' . $row['id'] : 'typed:' . mb_substr(strtolower(trim($credential)), 0, 180);
}

require_once __DIR__ . '/../../helpers/browser-lock.php';   // browserFingerprint(), browserLockedUntil()

function rlDevice(array $body): string {
    return browserFingerprint(isset($body['device_sig']) ? (string)$body['device_sig'] : null);
}

function rlNow(): DateTime { return new DateTime('now', new DateTimeZone('Asia/Manila')); }

function rl_get(PDO $pdo, string $device, string $key): array {
    $st = $pdo->prepare("SELECT attempts, locked_until FROM login_attempts WHERE device_id = ? AND account_key = ?");
    $st->execute([$device, $key]);
    $r = $st->fetch(PDO::FETCH_ASSOC);
    if (!$r) return ['attempts' => 0, 'locked_until' => null];
    $until = $r['locked_until'] ? (new DateTime($r['locked_until'], new DateTimeZone('Asia/Manila')))->getTimestamp() : null;
    return ['attempts' => (int)$r['attempts'], 'locked_until' => $until];
}

function rl_set(PDO $pdo, string $device, string $key, int $attempts, ?int $lockedUntil): void {
    $tz   = new DateTimeZone('Asia/Manila');
    $lock = $lockedUntil ? (new DateTime('@' . $lockedUntil))->setTimezone($tz)->format('Y-m-d H:i:s') : null;
    $pdo->prepare(
        "INSERT INTO login_attempts (device_id, account_key, attempts, locked_until, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), locked_until = VALUES(locked_until), updated_at = VALUES(updated_at)"
    )->execute([$device, $key, $attempts, $lock, rlNow()->format('Y-m-d H:i:s')]);
}

function rl_clear(PDO $pdo, string $device, string $key): void {
    $pdo->prepare("DELETE FROM login_attempts WHERE device_id = ? AND account_key = ?")->execute([$device, $key]);
}

function rl_check(PDO $pdo, string $device, string $key, string $credential): void {
    $state = rl_get($pdo, $device, $key);
    $now   = time();
    // The whole browser is frozen while ANY account is locked on it
    $browserLock = browserLockedUntil($pdo, $device);
    if ($browserLock && $browserLock > $now && (empty($state['locked_until']) || $state['locked_until'] < $browserLock)) {
        $state['locked_until'] = $browserLock;
    }

    if (!empty($state['locked_until'])) {
        if ($now < $state['locked_until']) {
            $remaining = $state['locked_until'] - $now;
            $mins      = ceil($remaining / 60);

            auditLog([
                'actor_name'  => mb_substr($credential, 0, 100),
                'actor_type'  => 'guest',
                'action'      => 'ACCESS_DENIED',
                'module'      => 'Auth',
                'description' => 'Login blocked on this browser: too many failed attempts for "' . mb_substr($credential, 0, 100) . '" (locked)',
                'status'      => 'failed',
            ]);

            http_response_code(429);
            echo json_encode([
                'success'      => false,
                'error'        => "Too many failed attempts. Try again in {$mins} minute(s).",
                'locked_until' => $state['locked_until'],
                'retry_after'  => $remaining,
            ]);
            exit;
        }
        if (rl_get($pdo, $device, $key)['locked_until']) rl_clear($pdo, $device, $key);   // lock is over: start again from 0
    }
}

// ── Returns how many attempts are left after this failure ─────
function rl_fail(PDO $pdo, string $device, string $key): int {
    $state    = rl_get($pdo, $device, $key);
    $attempts = ($state['attempts'] ?? 0) + 1;

    if ($attempts >= MAX_ATTEMPTS) {
        rl_set($pdo, $device, $key, $attempts, time() + LOCKOUT_SECONDS);
        return 0;
    }
    rl_set($pdo, $device, $key, $attempts, null);
    return max(0, MAX_ATTEMPTS - $attempts);
}

function rl_success(PDO $pdo, string $device, string $key): void {
    rl_clear($pdo, $device, $key);
    // Light clean-up: forget old rows (no lock, not touched for a day)
    if (random_int(1, 50) === 1) {
        $pdo->prepare("DELETE FROM login_attempts WHERE updated_at < ? AND (locked_until IS NULL OR locked_until < ?)")
            ->execute([rlNow()->modify('-1 day')->format('Y-m-d H:i:s'), rlNow()->format('Y-m-d H:i:s')]);
    }
}

// ══════════════════════════════════════════════════════════════
// GENERAL HELPERS
// ══════════════════════════════════════════════════════════════
function jsonError(string $msg, int $code = 401, array $extra = []): never {
    http_response_code($code);
    echo json_encode(array_merge(['success' => false, 'error' => $msg], $extra));
    exit;
}

function checkPassword(string $input, ?string $hash): bool {
    if ($hash === null || $hash === '') {
        return false; // no password set — treat as invalid credentials
    }
    return password_verify($input, $hash);
}

// ══════════════════════════════════════════════════════════════
// READ INPUT
// ══════════════════════════════════════════════════════════════
$body       = json_decode(file_get_contents('php://input'), true) ?? [];
$credential = trim($body['username'] ?? '');
$password   = trim($body['password'] ?? '');
$deviceId   = rlDevice($body);

if (!$credential || !$password) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Username/email and password are required.']);
    exit;
}

// ══════════════════════════════════════════════════════════════
// AUTH LOGIC — one lookup in users, whatever the type
// ══════════════════════════════════════════════════════════════
try {
    $pdo     = getDB();
    $isEmail = str_contains($credential, '@');

    // Email → clients usually log in this way. Username → admins and workers.
    $where = $isEmail ? 'u.email = ?' : 'u.username = ?';

    $stmt = $pdo->prepare(
        "SELECT u.id, u.user_code, u.type, u.first_name, u.last_name, u.suffix,
                u.username, u.email, u.mobile, u.address, u.password AS pw_hash, u.status_id,
                s.label  AS status,
                sp.name  AS specialization,
                r.role   AS admin_role
         FROM users u
                  LEFT JOIN statuses        s  ON s.id  = u.status_id AND s.entity = 'user'
         LEFT JOIN specializations sp ON sp.id = u.specialization_id
         LEFT JOIN roles           r  ON r.user_id = u.id
         WHERE {$where}
         LIMIT 1"
    );
    $stmt->execute([$credential]);
    $row = $stmt->fetch() ?: null;

    // Lock check happens after the lookup so username and email share one counter
    $rlKey = rlKey($row, $credential);
    rl_check($pdo, $deviceId, $rlKey, $credential);

    // ── Unknown user or wrong password → same generic error ───
    $fullName = $row
        ? trim($row['first_name'] . ' ' . $row['last_name'] . ' ' . ($row['suffix'] ?? ''))
        : '';

    if (!$row || !checkPassword($password, $row['pw_hash'])) {
        $left  = rl_fail($pdo, $deviceId, $rlKey);
        $shown = mb_substr($credential, 0, 100);
        $desc  = $row
            ? 'Failed login: incorrect password for "' . $shown . '"'
            : 'Failed login: no account matches "' . $shown . '"';
        if ($left === 0) $desc .= ' — locked on this browser for 15 minutes';

        auditLog([
            'actor_user_id'  => $row['id'] ?? null,
            'actor_name'     => $row ? $fullName : $shown,
            'actor_type'     => $row['type'] ?? 'guest',
            'action'         => 'LOGIN_FAILED',
            'module'         => 'Auth',
            'description'    => $desc,
            'target_user_id' => $row['id'] ?? null,
            'target_type'    => $row ? 'users' : null,
            'target_id'      => $row['id'] ?? null,
            'target_label'   => $shown,
            'status'         => 'failed',
        ]);

        if ($left === 0) {
            // 5th wrong try: this browser is now locked
            jsonError('Too many failed attempts. Sign-in on this browser is paused for 15 minutes.', 429, [
                'attempts_left' => 0,
                'locked_until'  => time() + LOCKOUT_SECONDS,
                'retry_after'   => LOCKOUT_SECONDS,
            ]);
        }
        jsonError('Invalid credentials. Please try again.', 401, [
            'attempts_left' => $left,
        ]);
    }

    // ── Password is correct, now check the account status ─────
    // (not counted as a brute-force attempt)
    $statusLabel = strtolower($row['status'] ?? '');
    if ($statusLabel !== 'active') {
        $msg = match ($statusLabel) {
            'pending'   => 'Your account is not yet active. Please wait for approval.',
            'suspended' => 'Your account has been suspended. Please contact the administrator.',
            'inactive'  => 'Your account is inactive. Please contact the administrator.',
            default     => 'Your account is not active. Please contact the administrator.',
        };
        auditLog([
            'actor_user_id'  => $row['id'],
            'actor_name'     => $fullName,
            'actor_type'     => $row['type'],
            'action'         => 'LOGIN_FAILED',
            'module'         => 'Auth',
            'description'    => 'Login denied: account status is "' . ($row['status'] ?? 'unknown') . '"',
            'target_user_id' => $row['id'],
            'target_type'    => 'users',
            'target_id'      => $row['id'],
            'target_label'   => $row['username'] ?? $row['email'],
            'status'         => 'failed',
        ]);

        jsonError($msg, 403);
    }

    rl_success($pdo, $deviceId, $rlKey);

    // Remember the sign-in time (Philippine time) for "Last active" in Contacts
    try {
        $pdo->prepare("UPDATE users SET last_login_at = ? WHERE id = ?")
            ->execute([(new DateTime('now', new DateTimeZone('Asia/Manila')))->format('Y-m-d H:i:s'), $row['id']]);
    } catch (PDOException $e) { error_log('[SkillConnect] last_login_at: ' . $e->getMessage()); }

    // ── Build the user info ───────────────────────────────────
    $fullName = trim($row['first_name'] . ' ' . $row['last_name'] . ' ' . ($row['suffix'] ?? ''));
    $type     = $row['type'];        // superadmin | admin | worker | client
    $adminRole = $row['admin_role']; // NULL | superadmin | admin | admin/worker | admin/client

    // Anyone with a row in roles can open the admin side
    $hasAdminAccess = ($adminRole !== null);

    // Your old code used 'super_admin' (with underscore) as the role name.
    // Keep that value in the token so the rest of your system keeps working.
    $tokenRole = ($type === 'superadmin') ? 'super_admin' : $type;

    // New session: any other device signed in to this account is signed out
    $sid        = jwtStartSession((int)$row['id']);

    $claims = [
        'sub'              => $row['id'],
        'sid'              => $sid,
        'name'             => $fullName,
        'role'             => $tokenRole,
        'user_code'        => $row['user_code'],
        'admin_role'       => $adminRole,
        'has_admin_access' => $hasAdminAccess,
    ];
    if ($type === 'client') $claims['contact_code'] = $row['user_code']; // old key, kept for compatibility
    if ($type === 'worker') $claims['worker_code']  = $row['user_code']; // old key, kept for compatibility

    $token = jwtCreate($claims);

    auditLog([
        'actor_user_id'  => $row['id'],
        'actor_name'     => $fullName,
        'actor_type'     => $type,
        'action'         => 'LOGIN',
        'module'         => 'Auth',
        'description'    => ucfirst($type) . ' "' . ($row['username'] ?? $row['email']) . '" logged in',
        'target_user_id' => $row['id'],
        'target_type'    => 'users',
        'target_id'      => $row['id'],
        'target_label'   => $row['username'] ?? $row['email'],
        'status'         => 'success',
    ]);

    echo json_encode([
        'success' => true,
        'token'   => $token,
        'user'    => [
            'id'               => $row['id'],
            'contact_id'       => $row['id'],          // old key, kept for compatibility
            'user_code'        => $row['user_code'],
            'contact_code'     => $row['user_code'],   // old key, kept for compatibility
            'worker_code'      => $row['user_code'],   // old key, kept for compatibility
            'name'             => $fullName,
            'username'         => $row['username'],
            'email'            => $row['email'],
            'mobile'           => $row['mobile'],
            'address'          => $row['address'],
            'specialization'   => $row['specialization'],
            'type'             => $tokenRole,
            'admin_role'       => $adminRole,
            'has_admin_access' => $hasAdminAccess,
            'status'           => $row['status'],
            'status_id'        => $row['status_id'],
        ],
    ]);

} catch (PDOException $e) {
    http_response_code(500);
        error_log($e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}