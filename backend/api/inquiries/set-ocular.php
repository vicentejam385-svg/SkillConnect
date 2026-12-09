<?php
// backend/api/inquiries/set-ocular.php
// ADMIN: "Set schedule" on a New inquiry — book the ocular visit on the date and time picked,
// with an available worker. The client gets an email + SMS, the worker an Inbox message + email.
//   POST { inquiry_id, date: 'YYYY-MM-DD', start_time: 'HH:MM', length: minutes, worker_user_id }
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function soFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') soFail('Method not allowed.', 405);
$auth = requireAdminAccess();
$body = json_decode(file_get_contents('php://input'), true) ?? [];

$id     = (int)($body['inquiry_id'] ?? 0);
$date   = trim((string)($body['date'] ?? ''));
$time   = trim((string)($body['start_time'] ?? '09:00'));
$len    = (int)($body['length'] ?? 120);
$worker = (int)($body['worker_user_id'] ?? 0);

if (!$id) soFail('Inquiry not found.', 404);
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) soFail('Pick the date of the ocular visit.');
if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $time)) soFail('Pick a valid start time.');
if ($len < 30 || $len > 480) soFail('The visit must be between 30 minutes and 8 hours.');
if (!$worker) soFail('Choose a worker.');

$from = new DateTime($date . ' ' . $time . ':00', jobOrderTz());
$to   = (clone $from)->modify('+' . $len . ' minutes');
if ($to->format('Y-m-d') !== $date) soFail('The visit must end on the same day.');

try {
    $pdo = getDB();
    $res = inquiryScheduleOcular($pdo, $id, $from->format('Y-m-d H:i:s'), $to->format('Y-m-d H:i:s'), $worker, auditActor($auth));
    if (!$res['ok']) soFail($res['error']);
    echo json_encode([
        'success'  => true,
        'message'  => 'Ocular visit set for ' . svFmtSlot($from->format('Y-m-d H:i:s'), $to->format('Y-m-d H:i:s'))
                      . '. The client and the worker have been told.',
        'visit_id' => $res['visit_id'],
    ]);
} catch (PDOException $e) {
    error_log('[set-ocular] ' . $e->getMessage());
    soFail('Database error.', 500);
}