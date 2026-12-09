<?php
// backend/helpers/inquiry-flow.php
//
// The inquiry flow after the first email:
//   1. "Yes, proceed"  -> an ocular visit is booked on the inquiry (next free working day, 9:00–11:00 AM)
//                         and the client gets an email + SMS. The admin assigns a worker (and can move the date).
//   2. After the visit -> the admin uploads the quotation PDF. The client gets it by email (attached) + SMS,
//                         with "Yes, proceed", "Request a call" and "No, cancel".
//   3. "Yes, proceed"  -> Won: client account + login details, contact, job order, "job order created" email.
//      "Request a call"-> the admin calls, uploads an updated quotation and sends it again.
//      "No, cancel"    -> Lost.
//   4. Job order       -> the admin uploads the contract PDF; the client downloads it, signs it and uploads it back.
// Walk-in inquiries skip the first email and start at step 1.
require_once __DIR__ . '/inquiry-confirm.php';   // INQ_STATUS_*, Brevo mail, Manila time, SMS
require_once __DIR__ . '/site-visits.php';
require_once __DIR__ . '/holidays.php';
require_once __DIR__ . '/../middleware/audit.php';

if (!defined('INQ_QUOTE_DAYS')) {
    define('INQ_QUOTE_DAYS', 7);                         // the quotation buttons work for 7 days
    define('INQ_FILE_MAX', 10 * 1024 * 1024);            // PDF / photo uploads: 10 MB
    define('INQ_FILE_HOST', 'https://saddlebrown-swan-877763.hostingersite.com');
    define('INQ_OCULAR_DAYS_AHEAD', 3);                  // ocular visit: at least 3 working days from today
}

// ─────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────

function inqLoad(PDO $pdo, int $id): ?array
{
    $st = $pdo->prepare("SELECT i.*, s.label AS status FROM inquiries i LEFT JOIN statuses s ON s.id = i.status_id WHERE i.id = ?");
    $st->execute([$id]);
    return $st->fetch(PDO::FETCH_ASSOC) ?: null;
}

function inqCode(array $inq): string { return $inq['inquiry_code'] ?: ('#' . $inq['id']); }
function inqName(array $inq): string { return trim($inq['first_name'] . ' ' . $inq['last_name']); }
function inqFileUrl(?string $path): ?string { return $path ? INQ_FILE_HOST . '/' . ltrim($path, '/') : null; }

/** The latest ocular visit of an inquiry (not cancelled), or null. */
function inqOcularVisit(PDO $pdo, int $inquiryId): ?array
{
    $st = $pdo->prepare("SELECT id FROM schedules WHERE inquiry_id = ? AND visit_type = 'ocular' AND status_id <> ? ORDER BY id DESC LIMIT 1");
    $st->execute([$inquiryId, SV_CANCELLED]);
    $id = (int)$st->fetchColumn();
    return $id ? svLoad($pdo, $id) : null;
}

/** First working day (Mon–Fri, no holiday) at least INQ_OCULAR_DAYS_AHEAD working days from today. */
function inqPickOcularDay(): string
{
    $d = new DateTime('today', jobOrderTz());
    if (DEMO_MODE) return $d->modify('+1 day')->format('Y-m-d');
    $count = 0;
    for ($i = 0; $i < 60; $i++) {
        $d->modify('+1 day');
        if (!phIsWorkingDay($d->format('Y-m-d'))) continue;
        if (++$count >= INQ_OCULAR_DAYS_AHEAD) break;
    }
    return $d->format('Y-m-d');
}

/** SMS that never breaks the flow. Keep $msg under 160 characters. */
function inqSms(?string $mobile, string $msg): string
{
    $m = smsNormalizeMobile((string)$mobile);
    if (!$m) return 'skipped';
    $r = smsSend($m, mb_substr($msg, 0, 160));
    return $r['ok'] ? 'sent' : (!empty($r['skipped']) ? 'skipped' : 'failed');
}

/** Email in the SkillConnect style. $lines are HTML (escape before passing). $extra is HTML placed after the lines. */
function inqMailHtml(string $name, string $heading, array $lines, string $extra = ''): string
{
    $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $year = date('Y');
    $para = '';
    foreach ($lines as $l) $para .= "<p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px'>{$l}</p>";
    return "<!DOCTYPE html><html><head><meta charset='UTF-8'></head>
<body style=\"font-family:'Helvetica Neue',Arial,sans-serif;background:#f9fafb;margin:0;padding:0\">
  <div style='max-width:480px;margin:40px auto;background:#ffffff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,0.08);overflow:hidden'>
    <div style='background:#059669;padding:28px 40px;text-align:center'>
      <h1 style='color:#ffffff;margin:0;font-size:20px;font-weight:700'>{$e($heading)}</h1>
      <p style='color:#a7f3d0;margin:4px 0 0;font-size:13px'>SkillConnect · Emerald Builders and Construction</p>
    </div>
    <div style='padding:32px 40px'>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px'>Hi <strong>{$e($name)}</strong>,</p>
      {$para}{$extra}
    </div>
    <div style='background:#f3f4f6;padding:18px 40px;text-align:center;color:#9ca3af;font-size:12px'>
      &copy; {$year} Emerald Builders &amp; Construction. All rights reserved.
    </div>
  </div>
</body></html>";
}

/** A small table of label => value rows for emails. */
function inqMailRows(array $rows): string
{
    $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $h = '';
    foreach ($rows as $k => $v) {
        if ($v === null || $v === '') continue;
        $h .= "<tr><td style='padding:6px 0;color:#6b7280;font-size:13px;width:110px;vertical-align:top'>{$e($k)}</td>"
            . "<td style='padding:6px 0;color:#065f46;font-size:14px;font-weight:600'>" . nl2br($e($v)) . "</td></tr>";
    }
    return "<div style='background:#f0fdf4;border:1px solid #a7f3d0;border-radius:10px;padding:10px 18px;margin:18px 0'><table style='width:100%;border-collapse:collapse'>{$h}</table></div>";
}

function inqMailButton(string $label, string $url, bool $primary = true): string
{
    $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $style = $primary
        ? 'background:#059669;color:#ffffff;border:1px solid #059669'
        : 'background:#ffffff;color:#374151;border:1px solid #d1d5db';
    return "<a href='{$e($url)}' style='display:block;text-align:center;{$style};text-decoration:none;font-weight:600;font-size:14px;padding:12px 10px;border-radius:8px;margin:0 0 8px'>{$e($label)}</a>";
}

/**
 * Send one email through Brevo, optionally with one file attached ($file = ['path' => absolute path, 'name' => 'x.pdf']).
 * Never throws; returns true when Brevo accepted it.
 */
function inqSendMail(string $email, string $name, string $subject, string $html, ?array $file = null): bool
{
    if (!defined('BREVO_API_KEY') || BREVO_API_KEY === '') {
        error_log("[SkillConnect DEV] Email to {$email} skipped (no Brevo key): {$subject}");
        return false;
    }
    $payload = [
        'sender'      => ['name' => JOB_OFFER_FROM_NAME, 'email' => JOB_OFFER_FROM_EMAIL],
        'to'          => [['email' => $email, 'name' => $name ?: $email]],
        'subject'     => $subject,
        'htmlContent' => $html,
    ];
    if ($file && is_file($file['path']) && filesize($file['path']) <= INQ_FILE_MAX) {
        $payload['attachment'] = [[
            'content' => base64_encode((string)file_get_contents($file['path'])),
            'name'    => preg_replace('/[^A-Za-z0-9._ -]/', '_', $file['name']) ?: 'document.pdf',
        ]];
    }
    try {
        $ch = curl_init('https://api.brevo.com/v3/smtp/email');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_TIMEOUT        => 20,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_POSTFIELDS     => json_encode($payload),
            CURLOPT_HTTPHEADER     => ['accept: application/json', 'api-key: ' . BREVO_API_KEY, 'content-type: application/json'],
        ]);
        $response = curl_exec($ch);
        $http     = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err      = curl_error($ch);
        curl_close($ch);
        if ($http < 200 || $http >= 300) {
            error_log("[SkillConnect] Email failed. HTTP {$http} | curl: {$err} | response: {$response}");
            return false;
        }
        return true;
    } catch (Throwable $e) {
        error_log('[SkillConnect] Email error: ' . $e->getMessage());
        return false;
    }
}

/**
 * Save an uploaded file into /uploads/<folder>/ with a random name.
 * PDF always; JPG / PNG too when $images is true. Max INQ_FILE_MAX.
 * Returns ['ok' => true, 'path' => 'uploads/...', 'abs' => '/full/path', 'name' => original name]
 *      or ['ok' => false, 'error' => '...'].
 */
function inqSaveUpload(string $field, string $folder, string $prefix, bool $images = false): array
{
    $f = $_FILES[$field] ?? null;
    if (!$f || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) return ['ok' => false, 'error' => 'Choose a file to upload.'];
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE || $f['size'] > INQ_FILE_MAX) {
        return ['ok' => false, 'error' => 'The file is too big. The limit is 10 MB.'];
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) return ['ok' => false, 'error' => 'The upload failed. Please try again.'];

    $mime = '';
    if (class_exists('finfo')) $mime = (string)(new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $head = (string)file_get_contents($f['tmp_name'], false, null, 0, 8);
    $isPdf = str_starts_with($head, '%PDF') && ($mime === '' || $mime === 'application/pdf');
    $ext = $isPdf ? 'pdf' : null;
    if (!$ext && $images) {
        if ($mime === 'image/jpeg' || str_starts_with($head, "\xFF\xD8\xFF")) $ext = 'jpg';
        elseif ($mime === 'image/png' || str_starts_with($head, "\x89PNG")) $ext = 'png';
    }
    if (!$ext) return ['ok' => false, 'error' => $images ? 'Upload a PDF, JPG or PNG file.' : 'Upload a PDF file.'];

    $dir = __DIR__ . '/../../uploads/' . $folder . '/';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return ['ok' => false, 'error' => 'The upload folder could not be created.'];
    $name = $prefix . '_' . bin2hex(random_bytes(12)) . '.' . $ext;   // random: the link can't be guessed
    if (!move_uploaded_file($f['tmp_name'], $dir . $name)) return ['ok' => false, 'error' => 'The file could not be saved.'];

    $orig = trim(preg_replace('/[^\pL\pN ._()-]/u', '_', (string)$f['name'])) ?: ('file.' . $ext);
    return ['ok' => true, 'path' => 'uploads/' . $folder . '/' . $name, 'abs' => $dir . $name, 'name' => mb_substr($orig, 0, 200)];
}

function inqAbsPath(string $path): string { return __DIR__ . '/../../' . ltrim($path, '/'); }

// ─────────────────────────────────────────────────────────────────────────────
// 1. Ocular visit
// ─────────────────────────────────────────────────────────────────────────────

/** Email + SMS to the inquiry contact about the ocular visit. $kind: booked | moved | cancelled */
function inquiryVisitNotice(PDO $pdo, int $visitId, string $kind): void
{
    try {
        $v = svLoad($pdo, $visitId);
        if (!$v || empty($v['inquiry_id'])) return;
        $inq = inqLoad($pdo, (int)$v['inquiry_id']);
        if (!$inq) return;
        $code = inqCode($inq);
        $name = trim((string)$inq['first_name']) ?: 'Client';
        $day  = (new DateTime($v['start_time'], jobOrderTz()))->format('M j');
        $from = (new DateTime($v['start_time'], jobOrderTz()))->format('g:i A');
        $to   = (new DateTime($v['end_time'], jobOrderTz()))->format('g:i A');
        $when = svFmtSlot($v['start_time'], $v['end_time']);

        if ($kind === 'cancelled') {
            $subject = 'Your ocular visit is cancelled – ' . $code;
            $lines   = ['The ocular visit for your inquiry <strong>' . htmlspecialchars($code) . '</strong> is cancelled. We will contact you about a new date if needed.'];
            $sms     = 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', your ocular visit for ' . $code . ' on ' . $day . ' is cancelled. We will contact you. - Emerald Builders';
        } else {
            $moved   = $kind === 'moved';
            $subject = ($moved ? 'New date for your ocular visit – ' : 'Your ocular visit is scheduled – ') . $code;
            $lines   = [
                $moved
                    ? 'The date of your ocular visit changed. Here is the new schedule.'
                    : 'We scheduled an <strong>ocular visit</strong> for your inquiry: our worker will check the site so we can prepare your quotation.',
                'Please make sure someone can let our worker in. If the date doesn’t work for you, reply to this email or call us at (02) 8667-0848.',
            ];
            $sms = 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', your ocular visit for ' . $code . ($moved ? ' moved to ' : ' is on ')
                 . $day . ', ' . $from . '-' . $to . '. See your email. - Emerald Builders';
        }
        $rows = inqMailRows([
            'Inquiry' => $code,
            'Service' => $inq['reason'],
            'When'    => $kind === 'cancelled' ? null : $when,
            'Address' => $inq['address'],
            'Worker'  => $kind === 'cancelled' ? null : ($v['worker_name'] ?: null),
        ]);
        if (!empty($inq['email'])) inqSendMail($inq['email'], inqName($inq), $subject, inqMailHtml($name, $kind === 'cancelled' ? 'Ocular visit cancelled' : 'Your ocular visit', $lines, $rows));
        inqSms($inq['mobile'], $sms);
    } catch (Throwable $e) {
        error_log('[inquiry-flow] visit notice failed for visit ' . $visitId . ': ' . $e->getMessage());
    }
}

/**
 * Book the ocular visit of an inquiry (no worker yet; the admin assigns one) and tell the client.
 * Returns ['ok' => true, 'visit_id', 'date'] or ['ok' => false, 'reason' => 'closed' | 'exists' | 'error']. Never throws.
 */
function inquiryStartOcular(PDO $pdo, int $inquiryId, bool $byClient = true, ?array $actor = null): array
{
    try {
        $inq = inqLoad($pdo, $inquiryId);
        if (!$inq || (int)$inq['status_id'] !== INQ_STATUS_NEW) return ['ok' => false, 'reason' => 'closed'];
        if ($old = inqOcularVisit($pdo, $inquiryId)) return ['ok' => false, 'reason' => 'exists', 'visit_id' => (int)$old['id']];

        $day = inqPickOcularDay();
        [$start, $end] = svDaySlot($day);   // 9:00–11:00 AM
        $now = jobOrderNow();
        $pdo->prepare(
            "INSERT INTO schedules (worker_user_id, client_user_id, job_order_id, inquiry_id, visit_type, start_time, end_time, description,
                                    status_id, prop_turn, prop_round, prop_customer_ok, prop_worker_ok, prop_at, auto_created)
             VALUES (NULL, ?, NULL, ?, 'ocular', ?, ?, ?, ?, NULL, 0, 1, 1, ?, 1)"
        )->execute([$inq['user_id'] ?: null, $inquiryId, $start, $end,
                    'Ocular inspection for inquiry ' . inqCode($inq) . ' (' . $inq['reason'] . ').', SV_SCHEDULED, $now]);
        $visitId = (int)$pdo->lastInsertId();
        svLogProposal($pdo, $visitId, 'system', 'final', $start, $end);

        $set = $byClient ? ", customer_answer = 'proceed', customer_answer_at = ?" : '';
        $args = $byClient ? ['ocular', $now, $inquiryId] : ['ocular', $inquiryId];
        $pdo->prepare("UPDATE inquiries SET stage = ? $set WHERE id = ?")->execute($args);

        auditLog(array_merge($actor ?? [
            'actor_user_id' => $inq['user_id'] ?: null,
            'actor_name'    => inqName($inq),
            'actor_type'    => $inq['user_id'] ? 'client' : 'guest',
        ], [
            'action'        => 'CREATE',
            'module'        => 'Schedules',
            'description'   => ($byClient ? 'Client proceeded with inquiry ' : 'Walk-in inquiry ') . inqCode($inq)
                               . ': ocular visit booked on ' . svFmtDay($day) . ', 9:00–11:00 AM',
            'target_type'   => 'inquiry',
            'target_id'     => $inquiryId,
            'target_label'  => inqCode($inq) . ' — ' . inqName($inq),
            'new_values'    => ['stage' => 'ocular', 'visit_date' => $day],
            'status'        => 'success',
        ]));

        inquiryVisitNotice($pdo, $visitId, 'booked');
        return ['ok' => true, 'visit_id' => $visitId, 'date' => $day];
    } catch (Throwable $e) {
        error_log('[inquiry-flow] start ocular failed for inquiry ' . $inquiryId . ': ' . $e->getMessage());
        return ['ok' => false, 'reason' => 'error'];
    }
}

/**
 * Admin "Set schedule": book the ocular visit of an inquiry on the date and time the admin picked,
 * optionally with a worker, and email + SMS the client. The inquiry stays New (stage = ocular).
 * $start / $end: 'Y-m-d H:i:s' (Manila). Returns ['ok' => true, 'visit_id'] or ['ok' => false, 'error' => '...'].
 */
function inquiryScheduleOcular(PDO $pdo, int $inquiryId, string $start, string $end, ?int $workerId, array $actor): array
{
    $inq = inqLoad($pdo, $inquiryId);
    if (!$inq) return ['ok' => false, 'error' => 'Inquiry not found.'];
    if ((int)$inq['status_id'] !== INQ_STATUS_NEW) return ['ok' => false, 'error' => 'This inquiry is already closed.'];
    if (inqOcularVisit($pdo, $inquiryId)) return ['ok' => false, 'error' => 'This inquiry already has an ocular visit. Change it in Site visits.'];
    if ($err = svCheckSlot($start, $end)) return ['ok' => false, 'error' => $err];
    if (!DEMO_MODE && substr($start, 0, 10) < svTomorrow()) return ['ok' => false, 'error' => 'Pick a date from tomorrow onwards.'];

    if ($workerId) {
        if ($err = svCheckWorker($pdo, svInquiryAsJob($pdo, $inquiryId), 'ocular', $workerId)) return ['ok' => false, 'error' => $err];
        if ($clash = svWorkerClash($pdo, $workerId, $start, $end)) return ['ok' => false, 'error' => 'This worker already has visit ' . $clash . ' at that time.'];
    }

    $now = jobOrderNow();
    $pdo->prepare(
        "INSERT INTO schedules (worker_user_id, client_user_id, job_order_id, inquiry_id, visit_type, start_time, end_time, description,
                                status_id, prop_turn, prop_round, prop_customer_ok, prop_worker_ok, prop_at, auto_created)
         VALUES (?, ?, NULL, ?, 'ocular', ?, ?, ?, ?, NULL, 0, 1, 1, ?, 0)"
    )->execute([$workerId ?: null, $inq['user_id'] ?: null, $inquiryId, $start, $end,
                'Ocular inspection for inquiry ' . inqCode($inq) . ' (' . $inq['reason'] . ').', SV_SCHEDULED, $now]);
    $visitId = (int)$pdo->lastInsertId();
    svLogProposal($pdo, $visitId, 'admin', 'final', $start, $end, (int)($actor['actor_user_id'] ?? 0) ?: null);
    // Don't undo a quotation that was already sent
    $pdo->prepare("UPDATE inquiries SET stage = 'ocular' WHERE id = ? AND (stage IS NULL OR stage IN ('awaiting_reply', 'ocular'))")->execute([$inquiryId]);

    auditLog(array_merge($actor, [
        'action'       => 'CREATE',
        'module'       => 'Schedules',
        'description'  => 'Set the ocular visit of inquiry ' . inqCode($inq) . ' on ' . svFmtSlot($start, $end),
        'target_type'  => 'inquiry',
        'target_id'    => $inquiryId,
        'target_label' => inqCode($inq) . ' — ' . inqName($inq),
        'new_values'   => ['stage' => 'ocular', 'visit' => svFmtSlot($start, $end), 'worker_user_id' => $workerId ?: null],
        'status'       => 'success',
    ]));

    inquiryVisitNotice($pdo, $visitId, 'booked');   // email + SMS to the client
    if ($workerId) {
        svNotify($pdo, $visitId, 'site_visit', 'Ocular inspection: ' . inqCode($inq), 'You are scheduled to check this site before the quotation is sent.');
    }
    return ['ok' => true, 'visit_id' => $visitId];
}

/** Inquiry closed (Lost): cancel its open ocular visit and tell the worker. */
function inquiryCloseVisits(PDO $pdo, int $inquiryId, string $why): void
{
    try {
        $st = $pdo->prepare("SELECT id, worker_user_id FROM schedules WHERE inquiry_id = ? AND status_id IN (?, ?, ?)");
        $st->execute([$inquiryId, SV_PENDING, SV_SCHEDULED, SV_IN_PROGRESS]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $v) {
            $pdo->prepare("UPDATE schedules SET status_id = ?, prop_turn = NULL WHERE id = ?")->execute([SV_CANCELLED, $v['id']]);
            if ($v['worker_user_id']) svNotify($pdo, (int)$v['id'], 'visit_update', 'Ocular inspection cancelled', $why, (int)$v['worker_user_id'], false);
        }
    } catch (Throwable $e) {
        error_log('[inquiry-flow] close visits failed for inquiry ' . $inquiryId . ': ' . $e->getMessage());
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Quotation
// ─────────────────────────────────────────────────────────────────────────────

/** Can the admin send (or re-send) the quotation? Returns an error or null. */
function inquiryQuoteBlock(PDO $pdo, array $inq): ?string
{
    if ((int)$inq['status_id'] !== INQ_STATUS_NEW) return 'This inquiry is already closed.';
    if (empty(trim((string)$inq['email']))) return 'This inquiry has no email address, so the quotation can’t be sent.';
    // The quotation can be sent any time while the inquiry is New (with or without an ocular visit)
    return null;
}

/** Save the quotation on the inquiry, make a new private link and email (PDF attached) + SMS the client. */
function inquirySendQuote(PDO $pdo, array $inq, array $file): array
{
    $token = bin2hex(random_bytes(32));
    $now   = jobOrderNow();
    $exp   = (new DateTime('now', jobOrderTz()))->modify('+' . INQ_QUOTE_DAYS . ' days')->format('Y-m-d H:i:s');
    $pdo->prepare(
        "UPDATE inquiries SET quote_path = ?, quote_name = ?, quote_version = quote_version + 1, quote_sent_at = ?,
                quote_token_hash = ?, quote_expires_at = ?, quote_answer = NULL, quote_answer_at = NULL, stage = 'quotation'
         WHERE id = ?"
    )->execute([$file['path'], $file['name'], $now, hash('sha256', $token), $exp, $inq['id']]);

    $code  = inqCode($inq);
    $name  = trim((string)$inq['first_name']) ?: 'Client';
    $again = (int)$inq['quote_version'] > 0;
    $yes   = inquiryResponseUrl($token, 'proceed');
    $call  = inquiryResponseUrl($token, 'call');
    $no    = inquiryResponseUrl($token, 'cancel');
    $e     = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $extra = inqMailRows(['Inquiry' => $code, 'Service' => $inq['reason'], 'Address' => $inq['address']])
        . "<p style='color:#111827;font-size:15px;font-weight:600;margin:18px 0 12px;text-align:center'>Do you want to proceed with this quotation?</p>"
        . inqMailButton('Yes, proceed', $yes)
        . inqMailButton('Request a call', $call, false)
        . inqMailButton('No, cancel', $no, false)
        . "<div style='margin:16px 0 0;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px'>"
        . "<p style='color:#374151;font-size:12px;font-weight:600;margin:0 0 6px'>Button not working? Copy this link into your browser:</p>"
        . "<p style='color:#059669;font-size:11px;margin:0;word-break:break-all;font-family:Consolas,Menlo,monospace'>{$e(inquiryResponseUrl($token))}</p></div>"
        . "<p style='color:#6b7280;font-size:12px;line-height:1.6;margin:14px 0 0;text-align:center'>These buttons work for " . INQ_QUOTE_DAYS . " days.</p>";
    $lines = [
        $again
            ? 'As discussed, here is the <strong>updated quotation</strong> for your project. It is attached to this email as a PDF.'
            : 'Thank you for your inquiry. Your <strong>quotation</strong> is attached to this email as a PDF.',
        'Please review it, then choose below. If you have questions, choose <strong>Request a call</strong> and we will call you.',
    ];
    $sent = inqSendMail($inq['email'], inqName($inq), ($again ? 'Updated quotation for ' : 'Your quotation for ') . $code,
        inqMailHtml($name, $again ? 'Your updated quotation' : 'Your quotation is ready', $lines, $extra),
        ['path' => $file['abs'] ?? inqAbsPath($file['path']), 'name' => 'Quotation ' . $code . '.pdf']);
    $sms = inqSms($inq['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', your ' . ($again ? 'updated ' : '') . 'quotation for ' . $code
        . ' is in your email. Please review and answer it there. - Emerald Builders');
    return ['email' => $sent ? 'sent' : 'failed', 'sms' => $sms];
}

/** Email the client that the job order was created (after "Yes, proceed" on the quotation). */
function inquiryJobOrderCreatedMail(PDO $pdo, int $jobOrderId): bool
{
    try {
        $st = $pdo->prepare(
            "SELECT jo.job_order_code, i.inquiry_code, i.reason, i.address, i.first_name, i.last_name, i.mobile,
                    COALESCE(c.email, i.email) AS email
             FROM job_orders jo LEFT JOIN inquiries i ON i.id = jo.inquiry_id LEFT JOIN users c ON c.id = jo.client_user_id
             WHERE jo.id = ?"
        );
        $st->execute([$jobOrderId]);
        $r = $st->fetch(PDO::FETCH_ASSOC);
        if (!$r || empty($r['email'])) return false;
        $name = trim((string)$r['first_name']) ?: 'Client';
        $html = inqMailHtml($name, 'Your job order is created', [
            'Thank you for accepting our quotation. Your job order <strong>' . htmlspecialchars((string)$r['job_order_code']) . '</strong> is now created.',
            'Next, we will send you the <strong>contract</strong>. Sign in to SkillConnect to download it, sign it, and upload the signed copy.',
        ], inqMailRows(['Job order' => $r['job_order_code'], 'Inquiry' => $r['inquiry_code'], 'Service' => $r['reason'], 'Address' => $r['address']])
           . "<p style='text-align:center;margin:22px 0 4px'>" . inqMailButton('Open my job orders', JOB_OFFER_APP_URL . '/customer/job-orders') . "</p>");
        $ok = inqSendMail($r['email'], trim($r['first_name'] . ' ' . $r['last_name']), 'Your job order ' . $r['job_order_code'] . ' is created', $html);
        inqSms($r['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', your job order ' . $r['job_order_code'] . ' is created. Check your email for next steps. - Emerald Builders');
        return $ok;
    } catch (Throwable $e) {
        error_log('[inquiry-flow] job order mail failed for ' . $jobOrderId . ': ' . $e->getMessage());
        return false;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Contract
// ─────────────────────────────────────────────────────────────────────────────

/** Email (contract attached) + SMS to the client: download, sign and upload the contract. */
function jobContractNotify(PDO $pdo, int $jobOrderId): array
{
    $st = $pdo->prepare(
        "SELECT jo.*, c.first_name, c.last_name, c.email, c.mobile, i.reason
         FROM job_orders jo LEFT JOIN users c ON c.id = jo.client_user_id LEFT JOIN inquiries i ON i.id = jo.inquiry_id
         WHERE jo.id = ?"
    );
    $st->execute([$jobOrderId]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) return ['email' => 'skipped', 'sms' => 'skipped'];
    $code = $jo['job_order_code'] ?: ('#' . $jobOrderId);
    $name = trim((string)$jo['first_name']) ?: 'Client';
    $sent = false;
    if (!empty($jo['email'])) {
        $html = inqMailHtml($name, 'Your contract is ready', [
            'The contract for your job order <strong>' . htmlspecialchars($code) . '</strong> is ready. It is attached to this email.',
            '<strong>What to do:</strong> download and print the contract, sign it, then sign in to SkillConnect and upload the signed copy (PDF or a clear photo) under <strong>My job orders</strong>.',
            'We start scheduling the work once we receive the signed contract.',
        ], inqMailRows(['Job order' => $code, 'Service' => $jo['reason'] ?: $jo['description']])
           . "<p style='text-align:center;margin:22px 0 4px'>" . inqMailButton('Upload the signed contract', JOB_OFFER_APP_URL . '/customer/job-orders') . "</p>");
        $sent = inqSendMail($jo['email'], trim($jo['first_name'] . ' ' . $jo['last_name']), 'Contract for your job order ' . $code, $html,
            ['path' => inqAbsPath((string)$jo['contract_path']), 'name' => 'Contract ' . $code . '.pdf']);
    }
    $sms = inqSms($jo['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', the contract for ' . $code
        . ' is ready. Sign it and upload it in My job orders. - Emerald Builders');
    return ['email' => $sent ? 'sent' : (empty($jo['email']) ? 'skipped' : 'failed'), 'sms' => $sms];
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Completion report (job order Complete)
// ─────────────────────────────────────────────────────────────────────────────

/** Email (report attached) + SMS to the client: the job is complete, here is the report. */
function jobReportNotify(PDO $pdo, int $jobOrderId): array
{
    $st = $pdo->prepare(
        "SELECT jo.*, c.first_name, c.last_name, c.email, c.mobile, i.reason
         FROM job_orders jo LEFT JOIN users c ON c.id = jo.client_user_id LEFT JOIN inquiries i ON i.id = jo.inquiry_id
         WHERE jo.id = ?"
    );
    $st->execute([$jobOrderId]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) return ['email' => 'skipped', 'sms' => 'skipped'];
    $code = $jo['job_order_code'] ?: ('#' . $jobOrderId);
    $name = trim((string)$jo['first_name']) ?: 'Client';
    $sent = false;
    if (!empty($jo['email'])) {
        $html = inqMailHtml($name, 'Your job is complete', [
            'Your job order <strong>' . htmlspecialchars($code) . '</strong> is complete. Thank you for choosing Emerald Builders &amp; Construction!',
            'The <strong>completion report</strong> is attached to this email. You can also download it any time from <strong>My job orders</strong> in SkillConnect.',
        ], inqMailRows([
            'Job order' => $code,
            'Service'   => $jo['reason'] ?: $jo['description'],
            'Completed' => $jo['completed_at'] ? (new DateTime($jo['completed_at'], jobOrderTz()))->format('M j, Y') : null,
        ]) . "<p style='text-align:center;margin:22px 0 4px'>" . inqMailButton('Open my job orders', JOB_OFFER_APP_URL . '/customer/job-orders') . "</p>");
        $sent = inqSendMail($jo['email'], trim($jo['first_name'] . ' ' . $jo['last_name']), 'Completion report for job order ' . $code, $html,
            ['path' => inqAbsPath((string)$jo['report_path']), 'name' => 'Completion report ' . $code . '.pdf']);
    }
    $sms = inqSms($jo['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', job order ' . $code
        . ' is complete. The completion report is in your email and account. - Emerald Builders');
    return ['email' => $sent ? 'sent' : (empty($jo['email']) ? 'skipped' : 'failed'), 'sms' => $sms];
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Contract of a Won inquiry (before the job order exists)
//    Admin uploads it (Contacts → Contract), the client signs it online or by hand,
//    and the job order is created when the signed copy arrives.
// ─────────────────────────────────────────────────────────────────────────────

/** Email (contract attached) + SMS: the contract is ready to sign. */
function inquiryContractNotify(PDO $pdo, int $inquiryId): array
{
    $inq = inqLoad($pdo, $inquiryId);
    if (!$inq) return ['email' => 'skipped', 'sms' => 'skipped'];
    $code = inqCode($inq);
    $name = trim((string)$inq['first_name']) ?: 'Client';
    $sent = false;
    if (!empty($inq['email'])) {
        $html = inqMailHtml($name, 'Your contract is ready', [
            'The contract for your inquiry <strong>' . htmlspecialchars($code) . '</strong> is ready. It is attached to this email.',
            '<strong>How to sign:</strong> sign in to SkillConnect and open <strong>My inquiries</strong>. You can <strong>sign it online</strong>, or download and print it, sign it by hand, and upload the signed copy (PDF or a clear photo).',
            'We create your job order as soon as we receive the signed contract.',
        ], inqMailRows(['Inquiry' => $code, 'Service' => $inq['reason'], 'Address' => $inq['address']])
           . "<p style='text-align:center;margin:22px 0 4px'>" . inqMailButton('Sign the contract', JOB_OFFER_APP_URL . '/customer/inquiries') . "</p>");
        $sent = inqSendMail($inq['email'], inqName($inq), 'Contract for your inquiry ' . $code, $html,
            ['path' => inqAbsPath((string)$inq['contract_path']), 'name' => 'Contract ' . $code . '.pdf']);
    }
    $sms = inqSms($inq['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', the contract for ' . $code
        . ' is ready. Sign it in My inquiries. - Emerald Builders');
    return ['email' => $sent ? 'sent' : (empty($inq['email']) ? 'skipped' : 'failed'), 'sms' => $sms];
}

/** Email + SMS: we received the signed contract and the job order is created. */
function inquirySignedNotify(PDO $pdo, int $inquiryId, string $jobOrderCode): void
{
    try {
        $inq = inqLoad($pdo, $inquiryId);
        if (!$inq) return;
        $code = inqCode($inq);
        $name = trim((string)$inq['first_name']) ?: 'Client';
        if (!empty($inq['email'])) {
            $html = inqMailHtml($name, 'Your job order is created', [
                'We received your signed contract for inquiry <strong>' . htmlspecialchars($code) . '</strong>. Thank you!',
                'Your job order <strong>' . htmlspecialchars($jobOrderCode) . '</strong> is now created. We will schedule the work and keep you posted.',
            ], inqMailRows(['Job order' => $jobOrderCode, 'Inquiry' => $code, 'Service' => $inq['reason'], 'Address' => $inq['address']])
               . "<p style='text-align:center;margin:22px 0 4px'>" . inqMailButton('Open my job orders', JOB_OFFER_APP_URL . '/customer/job-orders') . "</p>");
            inqSendMail($inq['email'], inqName($inq), 'We received your signed contract – ' . $jobOrderCode, $html);
        }
        inqSms($inq['mobile'], 'SkillConnect: Hi ' . mb_substr($name, 0, 15) . ', we received your signed contract. Job order '
            . $jobOrderCode . ' is created. - Emerald Builders');
    } catch (Throwable $e) {
        error_log('[inquiry-flow] signed notice failed for inquiry ' . $inquiryId . ': ' . $e->getMessage());
    }
}