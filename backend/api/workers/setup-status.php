<?php
// backend/api/workers/setup-status.php
// GET — first-time setup status of the signed-in worker.
//   { success, pending, steps: { password, address, license } }
// A worker's setup is finished when they have changed the default password, have an
// address on their profile and have uploaded at least one license. Once all three are
// done the account is marked as set up for good (deleting a license later won't lock it again).
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$auth = requireAuth();
$me   = (int)($auth['sub'] ?? 0);

try {
    $pdo  = getDB();
    $stmt = $pdo->prepare("SELECT type, password, address, setup_pending, setup_pw_hash FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$me]);
    $u = $stmt->fetch(PDO::FETCH_ASSOC);

    // Only workers have a first-time setup
    if (!$u || $u['type'] !== 'worker' || (int)$u['setup_pending'] !== 1) {
        echo json_encode(['success' => true, 'pending' => false]);
        exit;
    }

    $lic = $pdo->prepare("SELECT COUNT(*) FROM licenses WHERE user_id = ?");
    $lic->execute([$me]);

    $steps = [
        'password' => empty($u['setup_pw_hash']) || !hash_equals((string)$u['setup_pw_hash'], (string)$u['password']),
        'address'  => trim((string)$u['address']) !== '',
        'license'  => (int)$lic->fetchColumn() > 0,
    ];

    if ($steps['password'] && $steps['address'] && $steps['license']) {
        $pdo->prepare("UPDATE users SET setup_pending = 0, setup_pw_hash = NULL WHERE id = ?")->execute([$me]);
        echo json_encode(['success' => true, 'pending' => false, 'just_finished' => true, 'steps' => $steps]);
        exit;
    }

    echo json_encode(['success' => true, 'pending' => true, 'steps' => $steps]);
} catch (Throwable $e) {
    error_log('[setup-status] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not check your account setup.']);
}