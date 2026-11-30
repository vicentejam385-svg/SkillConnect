<?php
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/password-notice.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$auth = requireAdminAccess();

if (!in_array($auth['role'] ?? '', ['superadmin', 'super_admin'], true)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Only Super Admin can reset client passwords.']);
    exit;
}

$body      = json_decode(file_get_contents('php://input'), true);
$contactId = (int)($body['contact_id'] ?? 0);
$password  = $body['password'] ?? '';

if (!$contactId) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'contact_id is required.']);
    exit;
}
if (strlen($password) < 8) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Password must be at least 8 characters.']);
    exit;
}

try {
    $pdo = getDB();

    $chk = $pdo->prepare("SELECT id, user_code, first_name, last_name, email FROM users WHERE id = ? AND type = 'client'");
    $chk->execute([$contactId]);
    $client = $chk->fetch();
    if (!$client) {
        http_response_code(404);
        echo json_encode(['success' => false, 'error' => 'Client not found.']);
        exit;
    }

    // If the customer hasn't changed the emailed password yet, they still have to change this new one
    $newHash = password_hash($password, PASSWORD_BCRYPT);
    $pdo->prepare("UPDATE users SET password = ?, setup_pw_hash = IF(setup_pending = 1, ?, setup_pw_hash) WHERE id = ? AND type = 'client'")
        ->execute([$newHash, $newHash, $contactId]);

    // Let the client know by email (includes the new password)
    $cName     = trim($client['first_name'] . ' ' . $client['last_name']);
    $emailSent = passwordResetNotice($client['email'] ?? '', $cName, 'client', $password);

    auditLog(array_merge(auditActor($auth), [
        'action'         => 'PASSWORD_RESET',
        'module'         => 'Client Access',
        'description'    => 'Reset password for client "' . $cName . '" (' . $client['user_code'] . ')'
                          . ($emailSent ? ' (notice emailed)' : ' (notice email not sent)'),
        'target_user_id' => $contactId,
        'target_type'    => 'users',
        'target_id'      => $contactId,
        'target_label'   => $cName,
    ]));

    echo json_encode([
        'success'    => true,
        'message'    => 'Password reset successfully.',
        'email_sent' => $emailSent,
    ]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Server error.']);
}