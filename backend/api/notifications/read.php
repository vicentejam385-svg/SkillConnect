<?php
// backend/api/notifications/read.php
// ADMIN: mark bell notifications as read.   POST { keys: ["inq-new:42", ...] }
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}
$auth = requireAuth();
if (!isAdminUser($auth)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Only admins can do this.']);
    exit;
}

$data = json_decode(file_get_contents('php://input'), true) ?? [];
$keys = array_values(array_unique(array_filter(array_map(
    fn($k) => is_string($k) && preg_match('/^[a-z\-]+:[0-9A-Za-z:\- ]{1,70}$/', $k) ? $k : null,
    (array)($data['keys'] ?? [])
))));
if (!$keys) { echo json_encode(['success' => true, 'marked' => 0]); exit; }
$keys = array_slice($keys, 0, 100);

try {
    $pdo = getDB();
    $now = (new DateTime('now', new DateTimeZone('Asia/Manila')))->format('Y-m-d H:i:s');
    $st  = $pdo->prepare("INSERT IGNORE INTO admin_notification_reads (user_id, notif_key, read_at) VALUES (?, ?, ?)");
    foreach ($keys as $k) $st->execute([(int)$auth['sub'], $k, $now]);
    echo json_encode(['success' => true, 'marked' => count($keys)]);
} catch (PDOException $e) {
    error_log('[SkillConnect] notifications/read: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not save.']);
}