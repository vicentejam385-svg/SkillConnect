<?php
// backend/api/schedules/confirm-visit.php
// The customer answers: did the worker visit your place?
//   POST { schedule_id, answer: 'yes' | 'no' }
// Asked after the worker checks in, or after the visit time is over. Answered once.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/site-visit-checkin.php';

handleCors();
header('Content-Type: application/json');

function cvFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') cvFail('Method not allowed.', 405);

$auth   = requireAuth();
$uid    = (int)($auth['sub'] ?? 0);
$body   = json_decode(file_get_contents('php://input'), true) ?? [];
$id     = (int)($body['schedule_id'] ?? 0);
$answer = (string)($body['answer'] ?? '');
if (!$id) cvFail('schedule_id is required.', 400);
if (!in_array($answer, ['yes', 'no'], true)) cvFail('Answer Yes or No.', 400);

try {
    $pdo = getDB();
    $v   = svLoad($pdo, $id);
    if (!$v) cvFail('Site visit not found.', 404);
    $clientId = (int)($v['client_user_id'] ?: ($v['job_client_id'] ?? 0));
    if (($auth['role'] ?? '') !== 'client' || $clientId !== $uid) cvFail('You can only answer for your own site visits.', 403);

    $state = vcState($v);
    if (!empty($v['customer_answer'])) cvFail('You already answered for this visit.');
    if (!$state['can_confirm']) cvFail('You can answer once the visit has started.');

    $now = jobOrderNow();
    $pdo->prepare("UPDATE schedules SET customer_answer = ?, customer_answer_at = ? WHERE id = ? AND customer_answer IS NULL")
        ->execute([$answer, $now, $id]);

    $code = $v['schedule_code'] ?? ('#' . $id);
    auditLog(array_merge(auditActor($auth), [
        'action'       => 'UPDATE',
        'module'       => 'Schedules',
        'description'  => 'Customer answered "' . ($answer === 'yes' ? 'Yes, the worker came' : 'No, the worker did not come') . '" for site visit ' . $code,
        'target_type'  => 'schedule',
        'target_id'    => $id,
        'target_label' => $code,
        'new_values'   => ['customer_answer' => $answer],
    ]));

    echo json_encode(['success' => true, 'message' => $answer === 'yes'
        ? 'Thank you for confirming!'
        : 'Thank you for telling us. Our admin will look into it and contact you.']);
} catch (PDOException $e) {
    error_log('[confirm-visit] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}