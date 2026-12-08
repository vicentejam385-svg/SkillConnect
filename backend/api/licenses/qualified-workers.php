<?php
// backend/api/licenses/qualified-workers.php
// ADMIN: for every service, the workers who have a valid license / certificate related to it
// (so they can be assigned even when it isn't their specialization).
//   GET → { success, services: { "electrical": { "12": "TESDA NC II - Electrical Installation" }, ... } }
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../helpers/credentials.php';

handleCors();
header('Content-Type: application/json');
requireAdminAccess();

try {
    $pdo = getDB();
    $out = [];
    foreach ($pdo->query("SELECT name FROM specializations")->fetchAll(PDO::FETCH_COLUMN) as $name) {
        $workers = credQualifiedWorkers($pdo, (string)$name);
        if ($workers) $out[strtolower(trim((string)$name))] = (object)$workers;
    }
    echo json_encode(['success' => true, 'services' => (object)$out]);
} catch (PDOException $e) {
    error_log('[qualified-workers] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}