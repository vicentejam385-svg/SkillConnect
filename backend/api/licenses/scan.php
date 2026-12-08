<?php
// backend/api/licenses/scan.php — reads + checks a license with Gemini Flash-Lite (preview before saving)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../lib/license_ai.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$auth = requireAuth();
$role = $auth['role'] ?? '';

// ── Input ─────────────────────────────────────────────────────
$body          = json_decode(file_get_contents('php://input'), true) ?? [];
$imageBase64   = $body['image']     ?? '';
$mimeType      = $body['mime_type'] ?? 'image/jpeg';
$userId        = (int)($body['user_id'] ?? $body['contact_id'] ?? 0);
$enteredExpiry = trim($body['expiry_date'] ?? '');
if ($role === 'worker') $userId = (int)$auth['sub'];

// The frontend may send "data:image/png;base64,...." — keep only the data part
if (preg_match('#^data:([\w/+.-]+);base64,(.*)$#s', $imageBase64, $m)) {
    $mimeType    = $m[1];
    $imageBase64 = $m[2];
}

if (!$imageBase64) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Image is required.']);
    exit;
}
if (!in_array($mimeType, ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], true)) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Only JPG, PNG, WEBP or PDF files can be scanned.']);
    exit;
}

// ── Load the user to compare with (optional) ─────────────────
$user = null;
if ($userId) {
    try {
        $stmt = getDB()->prepare("SELECT * FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        $user = $stmt->fetch() ?: null;
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}

// ── Check ─────────────────────────────────────────────────────
$services = [];
try { $services = licenseServiceNames(getDB()); } catch (PDOException $e) { error_log($e->getMessage()); }
$v = verifyLicense($imageBase64, $mimeType, $user, $enteredExpiry, $services);
if ($user) {
    try {
        $v = licenseApplyDuplicate($v, getDB(), (int)$user['id'], sha1((string)base64_decode($imageBase64)));
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}

if ($v['status'] === 'unavailable') {
    echo json_encode(['success' => false, 'error' => $v['message'], 'verification' => $v]);
    exit;
}
if ($v['checks']['document'] === 'not_id') {
    echo json_encode(['success' => false, 'error' => $v['message'], 'verification' => $v]);
    exit;
}
if ($v['read']['expiry_date'] === '' && empty($v['is_perk'])) {
    echo json_encode(['success' => false, 'error' => 'No expiry date found in the image. ' . $v['message'], 'verification' => $v]);
    exit;
}

echo json_encode([
    'success'      => true,
    'expiry_date'  => $v['read']['expiry_date'],   // '' for a perk (no expiry)
    'is_perk'      => !empty($v['is_perk']),
    'verification' => $v,
]);