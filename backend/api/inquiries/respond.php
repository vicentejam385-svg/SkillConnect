<?php
// backend/api/inquiries/respond.php
// PUBLIC (no login): the page the email buttons open. Two kinds of private links:
//   first email      answers: proceed | cancel
//       proceed -> an ocular visit is booked and the client gets the date by email + SMS
//       cancel  -> Lost
//   quotation email  answers: proceed | call | cancel
//       proceed -> Won: client account (login details emailed), contact, job order, "job order created" email
//       call    -> the admin is asked to call; they send an updated quotation afterwards
//       cancel  -> Lost
//   GET  ?t=<private link>              -> the inquiry summary, which kind of link, and the current answer
//   POST { t, answer }                  -> save the answer (every answer is final for that link)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';
require_once __DIR__ . '/../../helpers/inquiry-won.php';

handleCors();
header('Content-Type: application/json');
header('Cache-Control: no-store');

function irFail(string $msg, int $code = 422, array $extra = []): never
{
    http_response_code($code);
    echo json_encode(array_merge(['success' => false, 'error' => $msg], $extra));
    exit;
}

/** [inquiry, 'first' | 'quote'] for a private link, or [null, null]. */
function irFind(PDO $pdo, string $token): array
{
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) return [null, null];
    $hash = hash('sha256', $token);
    $st = $pdo->prepare("SELECT i.*, s.label AS status FROM inquiries i LEFT JOIN statuses s ON s.id = i.status_id
                         WHERE i.quote_token_hash = ? LIMIT 1");
    $st->execute([$hash]);
    if ($r = $st->fetch(PDO::FETCH_ASSOC)) return [$r, 'quote'];
    $inq = inquiryFindByToken($pdo, $token);
    return [$inq, $inq ? 'first' : null];
}

/** 'open', 'closed' or 'expired' for this link. */
function irState(array $inq, string $kind): string
{
    if ($kind === 'first') return inquiryAnswerState($inq);
    if ((int)$inq['status_id'] !== INQ_STATUS_NEW || $inq['stage'] !== 'quotation' || !empty($inq['quote_answer'])) return 'closed';
    if (!empty($inq['quote_expires_at']) && $inq['quote_expires_at'] < jobOrderNow()) return 'expired';
    return 'open';
}

/** Only what the client needs to see; nothing that identifies other records. */
function irPublic(PDO $pdo, array $inq, string $kind): array
{
    $sent = !empty($inq['created_at'])
        ? (new DateTime($inq['created_at'], new DateTimeZone('UTC')))->setTimezone(jobOrderTz())->format('Y-m-d H:i:s')
        : null;
    $v = inqOcularVisit($pdo, (int)$inq['id']);
    return [
        'kind'         => $kind,
        'inquiry_code' => $inq['inquiry_code'],
        'first_name'   => $inq['first_name'],
        'service'      => $inq['reason'],
        'address'      => $inq['address'],
        'sent_at'      => $kind === 'quote' ? $inq['quote_sent_at'] : $sent,
        'answer'       => $kind === 'quote' ? $inq['quote_answer'] : $inq['customer_answer'],
        'answer_at'    => $kind === 'quote' ? $inq['quote_answer_at'] : $inq['customer_answer_at'],
        'expires_at'   => $kind === 'quote' ? $inq['quote_expires_at'] : $inq['respond_expires_at'],
        'state'        => irState($inq, $kind),
        'stage'        => $inq['stage'],
        'decision'     => (int)$inq['status_id'] === INQ_STATUS_WON ? 'won' : ((int)$inq['status_id'] === INQ_STATUS_LOST ? 'lost' : null),
        'quote_url'    => $kind === 'quote' ? inqFileUrl($inq['quote_path']) : null,
        'ocular_start' => $v && (int)$v['status_id'] !== SV_CANCELLED ? $v['start_time'] : null,
        'ocular_end'   => $v && (int)$v['status_id'] !== SV_CANCELLED ? $v['end_time'] : null,
    ];
}

function irAudit(array $inq, string $description, array $old, array $new): void
{
    $who  = inqName($inq);
    $code = inqCode($inq);
    auditLog([
        'actor_user_id' => $inq['user_id'] ?: null,
        'actor_name'    => $who,
        'actor_type'    => $inq['user_id'] ? 'client' : 'guest',
        'action'        => isset($new['status_id']) ? 'STATUS_CHANGE' : 'UPDATE',
        'module'        => 'Inquiries',
        'description'   => $description,
        'target_type'   => 'inquiry',
        'target_id'     => (int)$inq['id'],
        'target_label'  => $code . ' — ' . $who,
        'old_values'    => $old,
        'new_values'    => $new,
        'status'        => 'success',
    ]);
}

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET', 'POST'], true)) irFail('Method not allowed.', 405);

$body  = $method === 'POST' ? (json_decode(file_get_contents('php://input'), true) ?? []) : [];
$token = trim((string)($method === 'POST' ? ($body['t'] ?? '') : ($_GET['t'] ?? '')));

try {
    $pdo = getDB();
    [$inq, $kind] = irFind($pdo, $token);
    if (!$inq) irFail('This link is not valid. Please use the buttons in the latest email we sent you.', 404);

    if ($method === 'GET') {
        echo json_encode(['success' => true, 'inquiry' => irPublic($pdo, $inq, $kind)]);
        exit;
    }

    $answer  = (string)($body['answer'] ?? '');
    $allowed = $kind === 'quote' ? ['proceed', 'call', 'cancel'] : ['proceed', 'cancel'];
    if (!in_array($answer, $allowed, true)) irFail('Choose one of the answers.', 400);

    $state = irState($inq, $kind);
    if ($state === 'closed')  irFail('This link was already answered, so the answer can no longer be changed.', 409, ['inquiry' => irPublic($pdo, $inq, $kind)]);
    if ($state === 'expired') irFail('This link has expired. Please contact us to continue with your inquiry.', 410, ['inquiry' => irPublic($pdo, $inq, $kind)]);

    $id   = (int)$inq['id'];
    $code = inqCode($inq);
    $now  = jobOrderNow();
    $reload = function () use ($pdo, $id, $kind) { return irPublic($pdo, inqLoad($pdo, $id), $kind); };

    // ── "No, cancel" (either email): Lost ───────────────────────────────────
    if ($answer === 'cancel') {
        $col = $kind === 'quote' ? 'quote_answer' : 'customer_answer';
        $upd = $pdo->prepare("UPDATE inquiries SET $col = 'cancel', {$col}_at = ?, status_id = ?, stage = NULL WHERE id = ? AND status_id = ?");
        $upd->execute([$now, INQ_STATUS_LOST, $id, INQ_STATUS_NEW]);
        if ($upd->rowCount() === 0) irFail('This inquiry is already closed.', 409, ['inquiry' => $reload()]);
        inquiryCloseVisits($pdo, $id, 'The client cancelled the inquiry, so this ocular visit is cancelled.');
        irAudit($inq, $kind === 'quote'
                ? 'Client declined the quotation of inquiry ' . $code . ' (marked as Lost automatically)'
                : 'Client cancelled inquiry ' . $code . ' (marked as Lost automatically)',
            [$col => $inq[$col], 'status_id' => (int)$inq['status_id']], [$col => 'cancel', 'status_id' => INQ_STATUS_LOST]);
        echo json_encode(['success' => true, 'message' => 'Your inquiry has been cancelled. Thank you for letting us know.', 'inquiry' => $reload()]);
        exit;
    }

    // ── First email: "Yes, proceed" -> ocular visit ─────────────────────────
    if ($kind === 'first') {
        $res = inquiryStartOcular($pdo, $id, true);
        if (!$res['ok'] && $res['reason'] === 'closed') irFail('This inquiry is already closed.', 409, ['inquiry' => $reload()]);
        if (!$res['ok']) {
            // Keep the answer; the admin books the visit by hand
            $pdo->prepare("UPDATE inquiries SET customer_answer = 'proceed', customer_answer_at = ?, stage = 'ocular' WHERE id = ? AND status_id = ?")
                ->execute([$now, $id, INQ_STATUS_NEW]);
        }
        $pub = $reload();
        $when = $pub['ocular_start']
            ? ' on ' . (new DateTime($pub['ocular_start'], jobOrderTz()))->format('l, F j') . ', ' . (new DateTime($pub['ocular_start'], jobOrderTz()))->format('g:i A')
              . ' – ' . (new DateTime($pub['ocular_end'], jobOrderTz()))->format('g:i A')
            : '';
        echo json_encode([
            'success' => true,
            'message' => $when
                ? 'Thank you! We scheduled an ocular visit' . $when . '. We sent the details to your email and mobile number.'
                : 'Thank you! Our team will contact you to schedule the ocular visit.',
            'inquiry' => $pub,
        ]);
        exit;
    }

    // ── Quotation: "Request a call" ─────────────────────────────────────────
    if ($answer === 'call') {
        $upd = $pdo->prepare("UPDATE inquiries SET quote_answer = 'call', quote_answer_at = ?, stage = 'call_requested'
                              WHERE id = ? AND status_id = ? AND stage = 'quotation' AND quote_answer IS NULL");
        $upd->execute([$now, $id, INQ_STATUS_NEW]);
        if ($upd->rowCount() === 0) irFail('This link was already answered.', 409, ['inquiry' => $reload()]);
        irAudit($inq, 'Client requested a call about the quotation of inquiry ' . $code,
            ['quote_answer' => $inq['quote_answer']], ['quote_answer' => 'call']);
        echo json_encode(['success' => true,
            'message' => 'Thank you! Our team will call you at ' . ($inq['mobile'] ?: 'your mobile number') . ' to talk about the quotation.',
            'inquiry' => $reload()]);
        exit;
    }

    // ── Quotation: "Yes, proceed" -> Won ────────────────────────────────────
    $res = inquiryAutoWon($pdo, $id);
    if (!$res['ok'] && $res['reason'] === 'decided') irFail('This inquiry is already closed.', 409, ['inquiry' => $reload()]);
    if (!$res['ok']) {
        // e.g. the email belongs to a staff account: keep the answer for the admin
        $pdo->prepare("UPDATE inquiries SET quote_answer = 'proceed', quote_answer_at = ? WHERE id = ? AND status_id = ?")
            ->execute([$now, $id, INQ_STATUS_NEW]);
        echo json_encode(['success' => true, 'message' => 'Thank you! Our team will contact you about the next steps.', 'inquiry' => $reload()]);
        exit;
    }
    // No job order yet: it is created later, after the contract is signed
    echo json_encode([
        'success' => true,
        'message' => $res['new_account']
            ? 'Thank you for accepting the quotation! We emailed your SkillConnect login details. Next, we will send you the contract.'
            : 'Thank you for accepting the quotation! We sent a confirmation to your email. Sign in to your SkillConnect account; next, we will send you the contract.',
        'inquiry' => $reload(),
    ]);
} catch (PDOException $e) {
    error_log('[SkillConnect] inquiry respond failed: ' . $e->getMessage());
    irFail('Something went wrong. Please try again.', 500);
}