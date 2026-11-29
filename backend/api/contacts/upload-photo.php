<?php
// backend/api/contacts/upload-photo.php
// Upload a profile photo for a customer (client) account.
// POST multipart/form-data: photo (JPG / PNG / WEBP, max 5 MB), user_id (optional)
//   - A customer can only change their own photo.
//   - An admin can change the photo of any client.
// Saved to /uploads/profile_photos/ (same folder as worker photos); users.profile_photo keeps the path.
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

$auth   = requireAuth();
$me     = (int)($auth['sub'] ?? 0);
$target = (int)($_POST['user_id'] ?? 0) ?: $me;

if ($target !== $me && !isAdminUser($auth)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'You can only change your own photo.']);
    exit;
}

$file = $_FILES['photo'] ?? null;
if (!$file || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Please choose a photo.']);
    exit;
}
if ($file['size'] > 5 * 1024 * 1024) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Photo must be under 5MB.']);
    exit;
}

// Check the real file type (not just the name)
$mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
$ext  = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? null;
if (!$ext || @getimagesize($file['tmp_name']) === false) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Only JPG, PNG or WEBP images are allowed.']);
    exit;
}

try {
    $pdo = getDB();

    $st = $pdo->prepare("SELECT id, type, profile_photo FROM users WHERE id = ?");
    $st->execute([$target]);
    $u = $st->fetch(PDO::FETCH_ASSOC);
    if (!$u || $u['type'] !== 'client') {
        http_response_code(404);
        echo json_encode(['success' => false, 'error' => 'Customer account not found.']);
        exit;
    }

    // public_html/uploads/profile_photos  (this file is in public_html/backend/api/contacts)
    $root = realpath(__DIR__ . '/../../..');
    $dir  = $root . '/uploads/profile_photos';
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) throw new RuntimeException('Could not create the upload folder.');

    $name = 'client_' . $target . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
    if (!move_uploaded_file($file['tmp_name'], $dir . '/' . $name)) throw new RuntimeException('Could not save the photo.');
    $path = 'uploads/profile_photos/' . $name;

    $pdo->prepare("UPDATE users SET profile_photo = ? WHERE id = ?")->execute([$path, $target]);

    // Remove the old photo file (only if it was in our folder)
    $old = (string)($u['profile_photo'] ?? '');
    if ($old !== '' && str_starts_with($old, 'uploads/profile_photos/') && basename($old) !== $name) {
        @unlink($root . '/' . $old);
    }

    echo json_encode(['success' => true, 'photo_path' => $path]);
} catch (Throwable $e) {
    error_log('[SkillConnect] contacts/upload-photo: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not upload the photo. Try again.']);
}