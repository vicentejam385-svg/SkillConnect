<?php
// backend/api/schedules/auto-ocular.php
// Admin clicks "Send date to customer" in Plan site visit.
//   POST { job_order_id, visit_type: 'ocular', date: 'YYYY-MM-DD' }
//        ocular: the date the admin picked (one of the 3 working days before the job starts)
//   POST { job_order_id, visit_type: 'progress' }
//        progress: a random free weekday between the job's start and end date
// Ocular also takes start_time ("HH:MM") and length (minutes). Progress (automatic) is 9:00–11:00 AM.
// The date is sent to the customer to accept or suggest another date.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/site-visits.php';

handleCors();
header('Content-Type: application/json');

function aoFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') aoFail('Method not allowed.', 405);

$auth  = requireAdminAccess();
$body  = json_decode(file_get_contents('php://input'), true) ?? [];
$jobId = (int)($body['job_order_id'] ?? 0);
$type  = (string)($body['visit_type'] ?? 'ocular');
$date  = trim((string)($body['date'] ?? ''));
if (!$jobId) aoFail('Choose the job order.', 400);
if (!in_array($type, ['ocular', 'progress'], true)) aoFail('Choose an ocular or progress inspection.', 400);
if ($type === 'ocular' && $date === '') aoFail('Pick the date of the ocular visit.');
// Ocular: start time + length chosen by the admin, e.g. start_time "13:30", length 90 (minutes)
$timeFrom = $timeTo = null;
if ($type === 'ocular') {
    $t   = trim((string)($body['start_time'] ?? '09:00'));
    $len = (int)($body['length'] ?? 120);
    if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $t)) aoFail('Pick a valid start time.');
    if ($len < 30 || $len > 480) aoFail('The visit must be between 30 minutes and 8 hours.');
    $from = new DateTime('2000-01-01 ' . $t . ':00');
    $to   = (clone $from)->modify('+' . $len . ' minutes');
    if ($to->format('Y-m-d') !== '2000-01-01') aoFail('The visit must end on the same day.');
    $timeFrom = $from->format('H:i:s');
    $timeTo   = $to->format('H:i:s');
}

try {
    $pdo = getDB();
    $jo  = svLoadJob($pdo, $jobId);
    if (!$jo) aoFail('Job order not found.', 404);
    if ($type === 'ocular' && (int)$jo['status_id'] !== JO_STATUS_SCHEDULED) aoFail('The ocular visit can be sent only when the job order is Scheduled.');
    if ($type === 'progress' && !in_array('progress', svAllowedTypes((int)$jo['status_id']), true)) aoFail('Progress inspections are for Scheduled, Active or In Progress job orders.');
    if (empty($jo['worker_user_id'])) aoFail('Assign a worker to this job order first.');
    if (empty($jo['start_date']) || empty($jo['end_date'])) aoFail('Set the start and end dates of the job order first.');
    if (svNoVisits($jo)) aoFail(SV_NO_VISITS_MSG);

    $res = svAutoOcular($pdo, $jobId, true, $type, $type === 'ocular' ? $date : null, $timeFrom, $timeTo);   // admin clicked "Send date to customer"
    if (!$res['ok']) {
        if ($res['reason'] === 'bad_date') aoFail($res['message']);
        aoFail([
            'exists'      => 'This job order already has an ocular visit.',
            'no_free_day' => 'No free weekday left between the job dates (from tomorrow). Please set the date yourself.',
            'no_date'     => 'Pick the date of the ocular visit.',
        ][$res['reason']] ?? 'Could not create the visit. Please try again.');
    }

    $v = svLoad($pdo, (int)$res['id']);
    auditLog(array_merge(auditActor($auth), [
        'action'         => 'CREATE',
        'module'         => 'Schedules',
        'description'    => 'Sent a' . ($type === 'ocular' ? 'n ocular' : ' progress') . ' visit date for job order ' . ($jo['job_order_code'] ?: '#' . $jobId) . ' to the customer',
        'target_user_id' => $jo['client_user_id'] ?? null,
        'target_type'    => 'schedule',
        'target_id'      => (int)$res['id'],
        'target_label'   => ($v['schedule_code'] ?? '#' . $res['id']) . ' — ' . trim((string)($v['worker_name'] ?? '')),
        'new_values'     => ['proposed_date' => $res['date']],
    ]));

    echo json_encode([
        'success' => true,
        'message' => 'Date sent: ' . svFmtDay($res['date']) . ', ' . ($timeFrom ? svFmtSlot($res['date'] . ' ' . $timeFrom, $res['date'] . ' ' . $timeTo) : '9:00–11:00 AM') . '. Waiting for the '
                     . (!empty($jo['client_user_id']) ? 'customer' : 'worker') . ' to answer.',
        'date'    => $res['date'],
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.', 'detail' => $e->getMessage()]);
}