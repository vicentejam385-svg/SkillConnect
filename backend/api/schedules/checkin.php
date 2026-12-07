<?php
// backend/api/schedules/checkin.php
// The assigned worker checks in at the site visit.
//   POST multipart: schedule_id, note, photo (JPG/PNG, max 5 MB)
// Allowed from 1 hour before the visit starts until the visit ends.
// For a job order visit the client is then asked (email + bell) to confirm that the worker came.
// For the ocular visit of an inquiry, the admin is the next step (send the quotation).
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/job-order-photos.php';
require_once __DIR__ . '/../../helpers/site-visit-checkin.php';

handleCors();
header('Content-Type: application/json');

function ciFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') ciFail('Method not allowed.', 405);

$auth = requireAuth();
$uid  = (int)($auth['sub'] ?? 0);
$id   = (int)($_POST['schedule_id'] ?? 0);
$note = trim((string)($_POST['note'] ?? ''));
if (!$id) ciFail('schedule_id is required.', 400);
if (mb_strlen($note) < 5) ciFail('Write a short note about the visit (what you checked or found).');
if (mb_strlen($note) > 1000) ciFail('The note is too long (1,000 characters at most).');

try {
    $pdo = getDB();
    $v   = svLoad($pdo, $id);
    if (!$v) ciFail('Site visit not found.', 404);
    if ((int)$v['worker_user_id'] !== $uid) ciFail('Only the worker going to this visit can check in.', 403);

    $now   = jobOrderNow();
    $state = vcState($v, $now);
    if ($state['checked_in']) ciFail('You already checked in for this visit.');
    if (!$state['can_check_in']) {
        if ($state['missed']) ciFail('The visit time is over. Please contact the admin.');
        ciFail('You can check in from 1 hour before the visit starts (' . svFmtSlot($v['start_time'], $v['end_time']) . ').');
    }

    // Photo taken at the site (same rules as progress photos: JPG or PNG, max 5 MB)
    $saved = jobOrderSaveUploadedPhoto((int)($v['job_order_id'] ?: 0), substr($now, 0, 10), 'visit' . $id);
    if (!$saved['ok']) ciFail($saved['error'], $saved['code']);

    // Ocular visit of an inquiry: the photo + note are the proof, so the visit is done right away
    // (the client has no account yet to confirm it). Job order visits wait for the client to confirm.
    $jobVisit = !empty($v['job_order_id']);
    $pdo->prepare("UPDATE schedules SET checkin_at = ?, checkin_photo = ?, checkin_note = ?, status_id = ? WHERE id = ? AND checkin_at IS NULL")
        ->execute([$now, $saved['path'], $note, $jobVisit ? SV_IN_PROGRESS : SV_COMPLETE, $id]);

    $code = $v['schedule_code'] ?? ('#' . $id);
    $for  = !empty($v['job_order_code']) ? ' for job order ' . $v['job_order_code']
          : (!empty($v['inquiry_code']) ? ' for inquiry ' . $v['inquiry_code'] : '');
    auditLog(array_merge(auditActor($auth), [
        'action'       => 'UPDATE',
        'module'       => 'Schedules',
        'description'  => 'Checked in at site visit ' . $code . $for . ($jobVisit ? '' : ' (visit marked as done)'),
        'target_type'  => 'schedule',
        'target_id'    => $id,
        'target_label' => $code,
        'new_values'   => ['checkin_at' => $now, 'note' => $note],
    ]));

    // Job order visit: ask the client to confirm that the worker came
    if ($jobVisit && (!empty($v['client_user_id']) || !empty($v['job_client_id']))) {
        svMailCustomer($pdo, $id, 'Did our worker visit your place?', [
            ($v['worker_name'] ?? 'Our worker') . ' checked in for your site visit today.',
            'Please open your account and tell us if the worker really came. This helps us make sure every visit happens.',
        ], 'Answer now');
    }

    echo json_encode(['success' => true, 'message' => $jobVisit
        ? 'Checked in. The customer will be asked to confirm your visit.'
        : 'Checked in. The visit is done, and the admin will prepare the quotation from your note.']);
} catch (PDOException $e) {
    error_log('[checkin] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}