<?php
// backend/helpers/site-visits.php
//
// Site visits (the `schedules` table):
//   ocular    inspection of an INQUIRY, before the quotation (booked when the client proceeds, see inquiry-flow.php).
//             Older ocular visits of job orders are still shown, but new ones are only made from inquiries.
//   progress  inspection while the job is Scheduled / In Progress
//   other     anything else
// Visits are Monday to Friday only, one day each, and a worker can't have two visits at the same time.
// The worker gets an Inbox message and an email for every new or changed visit.
//
// Ocular date agreement (automatic):
//   When a job order becomes Scheduled, the system picks a random free weekday between the job's
//   start and end dates (9:00–11:00 AM) and asks the CUSTOMER first. The customer accepts or suggests
//   another date, then the WORKER accepts or suggests another date, and so on. When both agree the
//   visit is Planned. After 3 suggestions the last answer can only be "accept" or "let the admin decide".
//   The admin can set the final date at any time.

require_once __DIR__ . '/job-order-status.php';
require_once __DIR__ . '/job-offers.php';   // email sending + license column helper
require_once __DIR__ . '/holidays.php';     // no site visits on holidays

if (!defined('SV_PENDING')) {
    define('SV_PENDING', 11);
    define('SV_SCHEDULED', 12);
    define('SV_IN_PROGRESS', 13);
    define('SV_COMPLETE', 14);
    define('SV_CANCELLED', 15);
    define('SV_DAY_START', '09:00:00');   // proposed visits are always 9:00–11:00 AM
    define('SV_DAY_END', '11:00:00');
    define('SV_MAX_ROUNDS', 3);           // "suggest another date" at most 3 times
    define('SV_ANSWER_DAYS', 2);          // flag for the admin after 2 days without an answer
}

function svOpenStatuses(): array { return [SV_PENDING, SV_SCHEDULED, SV_IN_PROGRESS]; }

function svTypeLabel(?string $type): string
{
    return ['ocular' => 'Ocular inspection', 'progress' => 'Progress inspection', 'other' => 'Site visit'][$type ?? ''] ?? 'Site visit';
}

/** One visit with its job order, worker, client and address. */
function svLoad(PDO $pdo, int $id): ?array
{
    $st = $pdo->prepare(
        "SELECT sc.*, s.label AS status,
                TRIM(CONCAT(COALESCE(w.first_name,''),' ',COALESCE(w.last_name,''))) AS worker_name,
                w.email AS worker_email,
                COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))), ''),
                         TRIM(CONCAT(COALESCE(i.first_name,''),' ',COALESCE(i.last_name,'')))) AS client_name,
                COALESCE(c.mobile, i.mobile) AS client_mobile,
                COALESCE(c.email, i.email) AS client_email,
                i.inquiry_code,
                jo.job_order_code, jo.status_id AS job_status_id, jo.worker_user_id AS job_worker_id,
                jo.client_user_id AS job_client_id, jo.start_date AS job_start_date, jo.end_date AS job_end_date,
                COALESCE(NULLIF(c.address, ''), i.address) AS address,
                sp.name AS service
         FROM schedules sc
         LEFT JOIN statuses s   ON s.id  = sc.status_id
         LEFT JOIN users w      ON w.id  = sc.worker_user_id
         LEFT JOIN job_orders jo ON jo.id = sc.job_order_id
         LEFT JOIN users c      ON c.id  = COALESCE(sc.client_user_id, jo.client_user_id)
         LEFT JOIN inquiries i  ON i.id  = COALESCE(sc.inquiry_id, jo.inquiry_id)
         LEFT JOIN specializations sp ON sp.name = COALESCE(NULLIF(i.reason, ''), jo.description)
         WHERE sc.id = ?"
    );
    $st->execute([$id]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

/** A job order with what a site visit needs. */
function svLoadJob(PDO $pdo, int $id): ?array
{
    $st = $pdo->prepare(
        "SELECT jo.*, sp.id AS service_id, sp.name AS service, ct.name AS contract_name,
                COALESCE(NULLIF(c.address, ''), i.address) AS address,
                TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))) AS client_name
         FROM job_orders jo
         LEFT JOIN inquiries i ON i.id = jo.inquiry_id
         LEFT JOIN users c     ON c.id = jo.client_user_id
         LEFT JOIN specializations sp ON sp.name = COALESCE(NULLIF(i.reason, ''), jo.description)
         LEFT JOIN contract_types ct  ON ct.id = jo.contract_type_id
         WHERE jo.id = ?"
    );
    $st->execute([$id]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

/** An inquiry shaped like a job order, so the worker checks and pickers work for its ocular visit. */
function svInquiryAsJob(PDO $pdo, int $inquiryId): array
{
    $st = $pdo->prepare(
        "SELECT i.id AS inquiry_id, i.inquiry_code, i.address, sp.id AS service_id, COALESCE(sp.name, i.reason) AS service,
                TRIM(CONCAT(i.first_name,' ',i.last_name)) AS client_name
         FROM inquiries i LEFT JOIN specializations sp ON sp.name = i.reason
         WHERE i.id = ?"
    );
    $st->execute([$inquiryId]);
    $row = $st->fetch(PDO::FETCH_ASSOC) ?: ['inquiry_id' => $inquiryId, 'service_id' => null, 'service' => null];
    return $row + ['id' => 0, 'worker_user_id' => null, 'status_id' => 0, 'start_date' => null, 'end_date' => null, 'contract_name' => null];
}

/** A 1-day job has no site visits at all (no ocular, no progress). Site visits start from 2-day contracts. */
function svNoVisits(array $jo): bool
{
    return preg_match('/^\s*1\s*day\s*$/i', (string)($jo['contract_name'] ?? '')) === 1;
}
const SV_NO_VISITS_MSG = 'Site visits are not available for 1-day contracts. They start from 2-day contracts.';

/** "2026-12-01T09:00" or "2026-12-01 09:00:00" -> "2026-12-01 09:00:00", or null. */
function svNormalizeTime($value): ?string
{
    $v = trim(str_replace('T', ' ', (string)$value));
    if ($v === '') return null;
    $dt = DateTime::createFromFormat('Y-m-d H:i:s', strlen($v) === 16 ? $v . ':00' : $v, jobOrderTz());
    return $dt ? $dt->format('Y-m-d H:i:s') : null;
}

/** Monday–Friday, same day, end after start, not in the past. Returns an error or null. */
function svCheckSlot(?string $start, ?string $end, bool $allowPast = false): ?string
{
    if (!$start || !$end) return 'Pick the date, start time and end time.';
    if ($end <= $start) return 'The end time must be after the start time.';
    if (substr($start, 0, 10) !== substr($end, 0, 10)) return 'A site visit must start and end on the same day.';
    $dow = (int)(new DateTime($start, jobOrderTz()))->format('N'); // 1 = Monday ... 7 = Sunday
    if (!DEMO_MODE && $dow >= 6) return 'Site visits are Monday to Friday only.';
    if (!DEMO_MODE && ($h = (phHolidays((int)substr($start, 0, 4))[substr($start, 0, 10)] ?? null))) return 'No site visits on holidays (' . $h . ').';
    if (!$allowPast && $start <= jobOrderNow()) return 'Pick a time later than now.';
    return null;
}

/** Code of another open visit of this worker that overlaps, or null. */
function svWorkerClash(PDO $pdo, int $workerId, string $start, string $end, ?int $excludeId = null): ?string
{
    $open = implode(',', svOpenStatuses());
    $st = $pdo->prepare(
        "SELECT COALESCE(schedule_code, CONCAT('#', id)) FROM schedules
         WHERE worker_user_id = ? AND status_id IN ($open)
           AND start_time < ? AND end_time > ? AND id <> ?
         LIMIT 1"
    );
    $st->execute([$workerId, $end, $start, $excludeId ?? 0]);
    $code = $st->fetchColumn();
    return $code ?: null;
}

/**
 * Workers who could go on a visit for this job, with notes for the picker.
 * Ocular visits need the job's specialization and a valid license.
 */
function svWorkerOptions(PDO $pdo, array $jo, ?string $start, ?string $end, ?int $excludeVisitId = null): array
{
    $licCol = jobOfferLicenseOwnerColumn($pdo);
    $st = $pdo->prepare(
        "SELECT u.id, TRIM(CONCAT(u.first_name,' ',u.last_name)) AS full_name, u.specialization_id,
                sp.name AS specialization,
                EXISTS (SELECT 1 FROM licenses l WHERE l.`$licCol` = u.id
                          AND l.expiry_date IS NOT NULL AND l.expiry_date >= ?) AS license_ok
         FROM users u
         LEFT JOIN specializations sp ON sp.id = u.specialization_id
         WHERE u.type = 'worker' AND u.status_id = 1
         ORDER BY u.first_name, u.last_name"
    );
    $st->execute([jobOrderToday()]);
    // Workers with a valid license / certificate related to the service (e.g. TESDA NC II)
    $related = credQualifiedWorkers($pdo, (string)($jo['service'] ?? ''));
    $out = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $w) {
        $wid  = (int)$w['id'];
        $spec = !empty($jo['service_id']) && (int)$w['specialization_id'] === (int)$jo['service_id'];
        $cred = $related[$wid] ?? null;
        $out[] = [
            'id'             => $wid,
            'full_name'      => $w['full_name'],
            'specialization' => $w['specialization'],
            // Same specialization, or a related license / certificate
            'matches'        => $spec || $cred !== null,
            'license_ok'     => (bool)$w['license_ok'] || $cred !== null,
            'via_credential' => !$spec ? $cred : null,
            'is_assigned'    => !empty($jo['worker_user_id']) && (int)$jo['worker_user_id'] === $wid,
            'busy_with'      => ($start && $end) ? svWorkerClash($pdo, $wid, $start, $end, $excludeVisitId) : null,
        ];
    }
    return $out;
}

/** Which visit types are allowed for this job order status. */
function svAllowedTypes(int $jobStatus): array
{
    // Ocular visits now belong to the inquiry (before the quotation), so job orders don't get new ones
    if ($jobStatus === JO_STATUS_UNDER_REVIEW) return ['other'];
    if ($jobStatus === JO_STATUS_SCHEDULED) return ['progress', 'other'];
    if (in_array($jobStatus, [JO_STATUS_IN_PROGRESS, JO_STATUS_ACTIVE], true)) return ['progress', 'other'];
    return [];
}

/** Check that a worker can go on this visit. Returns an error or null. */
function svCheckWorker(PDO $pdo, array $jo, string $type, int $workerId): ?string
{
    $opts = svWorkerOptions($pdo, $jo, null, null);
    foreach ($opts as $o) {
        if ($o['id'] !== $workerId) continue;
        if ($type === 'ocular') {
            if (!$o['matches']) return $o['full_name'] . ' does not specialise in ' . ($jo['service'] ?: 'this service') . ' and has no related license or certificate.';
            if (!$o['license_ok']) return $o['full_name'] . ' has no valid license.';
        }
        return null;
    }
    return 'Choose an active worker.';
}

function svFmtSlot(string $start, string $end): string
{
    $s = new DateTime($start, jobOrderTz());
    $e = new DateTime($end, jobOrderTz());
    return $s->format('D, M j, Y · g:i A') . ' – ' . $e->format('g:i A');
}

/**
 * Inbox message (+ email) to the visit's worker.
 * $type: 'site_visit' for a new visit, 'visit_update' for changes / cancellations / reschedule answers.
 */
function svNotify(PDO $pdo, int $visitId, string $type, string $title, ?string $body = null, ?int $workerId = null, bool $email = true): void
{
    try {
        $v = svLoad($pdo, $visitId);
        if (!$v) return;
        $wid = $workerId ?? (int)$v['worker_user_id'];
        if (!$wid) return;

        $pdo->prepare(
            "INSERT INTO worker_inbox (user_id, job_order_id, schedule_id, type, title, body, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)"
        )->execute([$wid, $v['job_order_id'] ?: null, $visitId, $type, mb_substr($title, 0, 200),
                    $body !== null ? mb_substr($body, 0, 500) : null, jobOrderNow()]);

        if (!$email) return;
        $w = $pdo->prepare("SELECT TRIM(CONCAT(first_name,' ',last_name)) AS n, email FROM users WHERE id = ?");
        $w->execute([$wid]);
        $worker = $w->fetch(PDO::FETCH_ASSOC);
        if (!$worker || empty($worker['email'])) return;

        $e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
        $lines = [];
        if ($body) $lines[] = $e($body);
        $lines[] = '<strong>' . $e(svTypeLabel($v['visit_type'])) . '</strong> · ' . $e(svFmtSlot($v['start_time'], $v['end_time']));
        if (!empty($v['address'])) $lines[] = 'Address: ' . $e($v['address']);
        if (!empty($v['job_order_code'])) $lines[] = 'Job order: ' . $e($v['job_order_code']) . ($v['service'] ? ' (' . $e($v['service']) . ')' : '');
        elseif (!empty($v['inquiry_code'])) $lines[] = 'Inquiry: ' . $e($v['inquiry_code']) . ($v['service'] ? ' (' . $e($v['service']) . ')' : '');
        $html = jobOrderMailHtml($worker['n'] ?: 'Worker', $title, $lines, 'Open my schedule', JOB_OFFER_APP_URL . '/worker/schedules');
        jobOfferSendMail($worker['email'], $worker['n'] ?: '', $title, $html);
    } catch (Throwable $e) {
        error_log('[site-visits] notify failed for visit ' . $visitId . ': ' . $e->getMessage());
    }
}


// ═════════════════════════════════════════════════════════════════════════════
// Ocular date agreement
// ═════════════════════════════════════════════════════════════════════════════

/** Tomorrow in the Philippines (YYYY-MM-DD). */
function svTomorrow(): string
{
    return (new DateTime('tomorrow', jobOrderTz()))->format('Y-m-d');
}

/** "2026-12-02" -> ["2026-12-02 09:00:00", "2026-12-02 11:00:00"] */
function svDaySlot(string $date): array
{
    return [$date . ' ' . SV_DAY_START, $date . ' ' . SV_DAY_END];
}

/** Code of another open visit this worker has on that day, or null. */
function svWorkerBusyDay(PDO $pdo, int $workerId, string $date, ?int $excludeId = null): ?string
{
    $open = implode(',', svOpenStatuses());
    $st = $pdo->prepare(
        "SELECT COALESCE(schedule_code, CONCAT('#', id)) FROM schedules
         WHERE worker_user_id = ? AND status_id IN ($open)
           AND start_time >= ? AND start_time < ? AND id <> ?
         LIMIT 1"
    );
    $next = (new DateTime($date, jobOrderTz()))->modify('+1 day')->format('Y-m-d');
    $st->execute([$workerId, $date . ' 00:00:00', $next . ' 00:00:00', $excludeId ?? 0]);
    $code = $st->fetchColumn();
    return $code ?: null;
}

/**
 * Can this date be used for the visit? Returns an error or null.
 * Weekday, from tomorrow, inside the job order dates, and the worker has no other visit that day.
 */
function svCheckProposedDate(PDO $pdo, string $date, ?string $jobStart, ?string $jobEnd, ?int $workerId, ?int $excludeId = null, ?string $visitType = null): ?string
{
    $d = DateTime::createFromFormat('!Y-m-d', $date, jobOrderTz());
    if (!$d || $d->format('Y-m-d') !== $date) return 'Pick a valid date.';
    if (!DEMO_MODE && (int)$d->format('N') >= 6) return 'Site visits are Monday to Friday only.';
    if (!DEMO_MODE && ($h = (phHolidays((int)substr($date, 0, 4))[$date] ?? null))) return 'No site visits on holidays (' . $h . '). Please pick another date.';
    $today = (new DateTime('today', jobOrderTz()))->format('Y-m-d');
    if ($date < (DEMO_MODE ? $today : svTomorrow())) return DEMO_MODE ? 'Pick today or a later date.' : 'Pick a date from tomorrow onwards.';
    // Ocular inspection: only one of the 3 working days right before the job starts
    if ($visitType === 'ocular' && $jobStart) {
        $days = svOcularDays($jobStart);
        if (!in_array($date, $days, true)) {
            return $days
                ? 'The ocular visit can only be on ' . implode(', ', array_map(fn($x) => (new DateTime($x, jobOrderTz()))->format('D, M j'), $days)) . '.'
                : 'No working day is left before the job order starts. The admin needs to move the start date.';
        }
        if ($workerId && svWorkerBusyDay($pdo, $workerId, $date, $excludeId)) return 'The worker already has another site visit on that day. Please pick another date.';
        return null;
    }
    if ($jobStart && $date < substr($jobStart, 0, 10)) return 'Pick a date on or after the job start date (' . svFmtDay($jobStart) . ').';
    if ($jobEnd && $date > substr($jobEnd, 0, 10)) return 'Pick a date on or before the job end date (' . svFmtDay($jobEnd) . ').';
    if ($workerId && svWorkerBusyDay($pdo, $workerId, $date, $excludeId)) return 'The worker already has another site visit on that day. Please pick another date.';
    return null;
}

function svFmtDay(string $date): string
{
    return (new DateTime(substr($date, 0, 10), jobOrderTz()))->format('D, M j, Y');
}

/** The days an ocular visit can be on: the 3 working days right before the job start (from tomorrow). */
function svOcularDays(string $jobStart): array
{
    if (DEMO_MODE) {   // demo: any day from today up to the job start date
        $out = [];
        $d   = new DateTime('today', jobOrderTz());
        for ($i = 0; $i < 120 && $d->format('Y-m-d') <= substr($jobStart, 0, 10); $i++, $d->modify('+1 day')) $out[] = $d->format('Y-m-d');
        return $out;
    }
    return array_values(array_filter(phWorkingDaysBefore(substr($jobStart, 0, 10), 3), fn($x) => $x >= svTomorrow()));
}

/** A random free weekday for the worker inside the job dates (from tomorrow), or null. */
function svPickRandomDay(PDO $pdo, array $jo, int $workerId): ?string
{
    if (empty($jo['start_date']) || empty($jo['end_date'])) return null;
    $from = max(substr($jo['start_date'], 0, 10), DEMO_MODE ? (new DateTime('today', jobOrderTz()))->format('Y-m-d') : svTomorrow());
    $to   = substr($jo['end_date'], 0, 10);
    $days = [];
    $d    = new DateTime($from, jobOrderTz());
    for ($i = 0; $i < 366 && $d->format('Y-m-d') <= $to; $i++, $d->modify('+1 day')) {
        if (DEMO_MODE) { $days[] = $d->format('Y-m-d'); continue; }
        if ((int)$d->format('N') >= 6) continue;
        if (isset(phHolidays((int)$d->format('Y'))[$d->format('Y-m-d')])) continue;   // skip holidays
        $days[] = $d->format('Y-m-d');
    }
    // Try the days in random order; the first one without another visit wins
    for ($n = count($days); $n > 0; $n--) {
        $k   = random_int(0, $n - 1);
        $day = $days[$k];
        $days[$k] = $days[$n - 1];
        if (!svWorkerBusyDay($pdo, $workerId, $day)) return $day;
    }
    return null;
}

/** Does the worker see this visit yet? Not while only the customer has the first proposal. */
function svWorkerCanSee(array $v): bool
{
    return !(($v['prop_turn'] ?? null) === 'customer' && empty($v['prop_worker_ok']));
}

/**
 * The agreement rules, without the database (easy to test).
 * $s = ['turn' => customer|worker|admin|null, 'round' => int, 'customer_ok' => 0|1, 'worker_ok' => 0|1]
 * $who = customer | worker | admin,  $action = accept | counter | escalate | final
 * Returns [new state, outcome] where outcome is 'final', 'customer', 'worker' or 'admin' (whose turn is next),
 * or [null, error message].
 */
function svAgreementStep(array $s, string $who, string $action): array
{
    $turn = $s['turn'] ?? null;
    if ($turn === null) return [null, 'This date is already settled.'];
    if ($action === 'final') {
        if ($who !== 'admin') return [null, 'Only the admin can set the final date.'];
        return [array_merge($s, ['turn' => null, 'customer_ok' => 1, 'worker_ok' => 1]), 'final'];
    }
    if ($who !== $turn) {
        return [null, $turn === 'admin' ? 'The admin will set the date.' : 'Waiting for the ' . $turn . ' to answer.'];
    }
    $other = $who === 'customer' ? 'worker' : 'customer';
    switch ($action) {
        case 'accept':
            if ($who === 'admin') return [null, 'Use "Set final date".'];
            $s[$who . '_ok'] = 1;
            if (!empty($s['customer_ok']) && !empty($s['worker_ok'])) {
                $s['turn'] = null;
                return [$s, 'final'];
            }
            $s['turn'] = $other;
            return [$s, $other];
        case 'counter':
            if ($who === 'admin') return [null, 'Use "Set final date".'];
            if ((int)$s['round'] >= SV_MAX_ROUNDS) {
                return [null, 'Another date was already suggested ' . SV_MAX_ROUNDS . ' times. Accept this date or let the admin decide.'];
            }
            $s['round'] = (int)$s['round'] + 1;
            $s[$who . '_ok']   = 1;
            $s[$other . '_ok'] = 0;
            $s['turn'] = $other;
            return [$s, $other];
        case 'escalate':
            if ($who === 'admin') return [null, 'Use "Set final date".'];
            $s['turn'] = 'admin';
            return [$s, 'admin'];
    }
    return [null, 'Unknown action.'];
}

/** Save one line of the agreement history. Never throws. */
function svLogProposal(PDO $pdo, int $visitId, string $by, string $action, ?string $start, ?string $end, ?int $userId = null): void
{
    try {
        $pdo->prepare(
            "INSERT INTO visit_proposals (schedule_id, proposed_by, user_id, action, start_time, end_time, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)"
        )->execute([$visitId, $by, $userId, $action, $start, $end, jobOrderNow()]);
    } catch (Throwable $e) {
        error_log('[site-visits] proposal log failed: ' . $e->getMessage());
    }
}

/** History per visit id: [visit_id => [ {by, action, start_time, end_time, created_at}, ... ]] */
function svProposalHistory(PDO $pdo, array $visitIds): array
{
    $ids = array_values(array_unique(array_filter(array_map('intval', $visitIds))));
    if (!$ids) return [];
    try {
        $in = implode(',', array_fill(0, count($ids), '?'));
        $st = $pdo->prepare(
            "SELECT schedule_id, proposed_by AS `by`, action, start_time, end_time, created_at
             FROM visit_proposals WHERE schedule_id IN ($in) ORDER BY id"
        );
        $st->execute($ids);
        $out = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $sid = (int)$r['schedule_id'];
            unset($r['schedule_id']);
            $out[$sid][] = $r;
        }
        return $out;
    } catch (Throwable $e) {
        return [];
    }
}

/** Email the customer of a visit. Never throws. */
function svMailCustomer(PDO $pdo, int $visitId, string $subject, array $lines, string $button = 'Open my job orders'): void
{
    try {
        $v = svLoad($pdo, $visitId);
        if (!$v || empty($v['client_email'])) return;
        // Ocular visit of an inquiry: the client is told by inquiryVisitNotice() (email + SMS), not here
        if (!empty($v['inquiry_id']) && empty($v['job_order_id'])) return;
        $e   = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
        $all = $lines;
        $all[] = '<strong>' . $e(svTypeLabel($v['visit_type'])) . '</strong> · ' . $e(svFmtSlot($v['start_time'], $v['end_time']));
        if (!empty($v['job_order_code'])) $all[] = 'Job order: ' . $e($v['job_order_code']) . ($v['service'] ? ' (' . $e($v['service']) . ')' : '');
        $name = trim((string)$v['client_name']) ?: 'Customer';
        $html = jobOrderMailHtml($name, $subject, $all, $button, JOB_OFFER_APP_URL . '/customer/job-orders');
        jobOfferSendMail($v['client_email'], $name, $subject, $html);
    } catch (Throwable $e) {
        error_log('[site-visits] customer mail failed for visit ' . $visitId . ': ' . $e->getMessage());
    }
}

/** Tell both sides that the date is final. */
function svAnnounceFinal(PDO $pdo, int $visitId, bool $workerSawItBefore, string $byText): void
{
    $v = svLoad($pdo, $visitId);
    if (!$v) return;
    $label = svTypeLabel($v['visit_type']);
    $day   = (new DateTime($v['start_time'], jobOrderTz()))->format('M j');
    if ($v['worker_user_id']) {
        svNotify($pdo, $visitId, $workerSawItBefore ? 'visit_update' : 'site_visit',
            'Site visit confirmed: ' . $label . ' on ' . $day, $byText . ' Please be at the site on time.');
    }
    svMailCustomer($pdo, $visitId, 'Your site visit is confirmed',
        [htmlspecialchars($byText, ENT_QUOTES, 'UTF-8') . ' Our worker'
         . ($v['worker_name'] ? ' <strong>' . htmlspecialchars($v['worker_name'], ENT_QUOTES, 'UTF-8') . '</strong>' : '')
         . ' will visit you on this date.']);
}

/**
 * Create the ocular visit for a job order that just became Scheduled and ask the customer.
 * Returns ['ok' => true, 'id', 'date'] or ['ok' => false, 'reason' => not_scheduled|exists|no_free_day|error].
 * Never throws.
 */
function svAutoOcular(PDO $pdo, int $jobOrderId, bool $byAdmin = false, string $type = 'ocular', ?string $date = null,
                      ?string $timeFrom = null, ?string $timeTo = null): array
{
    // Visits are created only when the admin clicks "Send date to customer" (Plan site visit).
    // Assigning a worker or moving the job to Scheduled no longer creates one.
    //   ocular:   the admin picks $date (one of the 3 working days before the start)
    //   progress: a random free weekday between the job's start and end date
    if (!$byAdmin) return ['ok' => false, 'reason' => 'manual'];
    if (!in_array($type, ['ocular', 'progress'], true)) return ['ok' => false, 'reason' => 'error'];
    try {
        $jo = svLoadJob($pdo, $jobOrderId);
        $okStatus = $type === 'ocular'
            ? (int)($jo['status_id'] ?? 0) === JO_STATUS_SCHEDULED
            : in_array('progress', svAllowedTypes((int)($jo['status_id'] ?? 0)), true);
        if (!$jo || !$okStatus || empty($jo['worker_user_id'])) {
            return ['ok' => false, 'reason' => 'not_scheduled'];
        }
        if (svNoVisits($jo)) return ['ok' => false, 'reason' => 'one_day'];   // 1-day job: no site visits
        if ($type === 'ocular') {
            $open = implode(',', array_merge(svOpenStatuses(), [SV_COMPLETE]));
            $ex = $pdo->prepare("SELECT id FROM schedules WHERE job_order_id = ? AND visit_type = 'ocular' AND status_id IN ($open) LIMIT 1");
            $ex->execute([$jobOrderId]);
            if ($found = $ex->fetchColumn()) return ['ok' => false, 'reason' => 'exists', 'id' => (int)$found];
        }

        $workerId = (int)$jo['worker_user_id'];
        $code     = $jo['job_order_code'] ?: ('#' . $jobOrderId);
        if ($type === 'ocular') {
            if (!$date) return ['ok' => false, 'reason' => 'no_date'];
            if ($why = svCheckProposedDate($pdo, $date, $jo['start_date'], $jo['end_date'], $workerId, null, 'ocular')) {
                return ['ok' => false, 'reason' => 'bad_date', 'message' => $why];
            }
            $day = $date;
        } else {
            $day = svPickRandomDay($pdo, $jo, $workerId);
            if (!$day) {
                jobOrderSystemLog($pdo, $jo, 'No free weekday for a progress visit of job order ' . $code . '. Plan it by hand.');
                return ['ok' => false, 'reason' => 'no_free_day'];
            }
        }

        // Ocular: the time the admin picked (start time + length). Progress (automatic): 9:00–11:00 AM.
        [$start, $end] = ($timeFrom && $timeTo) ? [$day . ' ' . $timeFrom, $day . ' ' . $timeTo] : svDaySlot($day);
        if ($timeFrom && $timeTo && ($why = svCheckSlot($start, $end))) return ['ok' => false, 'reason' => 'bad_date', 'message' => $why];
        $hasClient = !empty($jo['client_user_id']);
        // No customer account: the worker answers first and the admin can step in
        $turn = $hasClient ? 'customer' : 'worker';
        $now  = jobOrderNow();
        $pdo->prepare(
            "INSERT INTO schedules (worker_user_id, client_user_id, job_order_id, visit_type, start_time, end_time, description,
                                    status_id, prop_turn, prop_round, prop_customer_ok, prop_worker_ok, prop_at, auto_created)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 1)"
        )->execute([$workerId, $jo['client_user_id'] ?: null, $jobOrderId, $type, $start, $end,
                    $type === 'ocular' ? 'Ocular inspection before the work starts.' : 'Progress inspection of the ongoing work.',
                    SV_PENDING, $turn, $hasClient ? 0 : 1, $now]);
        $id = (int)$pdo->lastInsertId();
        svLogProposal($pdo, $id, 'system', 'propose', $start, $end);

        $v = svLoad($pdo, $id);
        jobOrderSystemLog($pdo, $jo, 'Proposed ' . strtolower(svTypeLabel($type)) . ' visit ' . ($v['schedule_code'] ?? '#' . $id) . ' for job order ' . $code
            . ' on ' . svFmtDay($day) . ', waiting for the ' . $turn, null, ['visit_date' => $day, 'waiting_for' => $turn]);

        if ($hasClient) {
            svMailCustomer($pdo, $id, 'Please confirm your site visit date', [
                $type === 'ocular'
                    ? 'Good news! A worker is now assigned to your job order. Before the work starts, our worker will visit your place to check the site.'
                    : 'Our worker would like to visit your place to check the progress of the work.',
                'Is this date okay for you? Open your account to <strong>accept it</strong> or <strong>suggest another date</strong>.',
            ], 'Confirm the date');
        } else {
            svNotify($pdo, $id, 'site_visit', 'Site visit date to confirm: ' . svTypeLabel($type) . ' on ' . (new DateTime($start, jobOrderTz()))->format('M j'),
                'Please confirm this date or suggest another one in My Schedule.');
        }
        return ['ok' => true, 'id' => $id, 'date' => $day];
    } catch (Throwable $e) {
        error_log('[site-visits] auto ocular failed for job order ' . $jobOrderId . ': ' . $e->getMessage());
        return ['ok' => false, 'reason' => 'error'];
    }
}

/**
 * Cancel the open visits of a job order (all, or only one worker's) and tell the people involved.
 * Returns how many were cancelled. Never throws.
 */
/**
 * The job order is complete: its open site visits are closed.
 * A visit the worker already checked in at becomes Complete; one that hasn't happened yet is cancelled.
 * Returns how many were closed. Never throws.
 */
function svCloseJobVisitsOnComplete(PDO $pdo, int $jobOrderId): int
{
    try {
        $open = implode(',', svOpenStatuses());
        $st = $pdo->prepare("SELECT id, worker_user_id, visit_type, prop_turn, prop_worker_ok, checkin_at FROM schedules
                             WHERE job_order_id = ? AND status_id IN ($open)");
        $st->execute([$jobOrderId]);
        $n = 0;
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $v) {
            $done = !empty($v['checkin_at']);
            $pdo->prepare("UPDATE schedules SET status_id = ?, prop_turn = NULL WHERE id = ?")
                ->execute([$done ? SV_COMPLETE : SV_CANCELLED, $v['id']]);
            $n++;
            if (!$done && $v['worker_user_id'] && svWorkerCanSee($v)) {
                svNotify($pdo, (int)$v['id'], 'visit_update', svTypeLabel($v['visit_type']) . ' cancelled',
                    'The job order is complete, so you don’t need to go on this visit.', (int)$v['worker_user_id'], false);
            }
        }
        return $n;
    } catch (Throwable $e) {
        error_log('[site-visits] close visits on complete failed for job order ' . $jobOrderId . ': ' . $e->getMessage());
        return 0;
    }
}

function svCancelJobVisits(PDO $pdo, int $jobOrderId, string $workerText, ?string $customerText = null, ?int $onlyWorkerId = null): int
{
    try {
        $open = implode(',', svOpenStatuses());
        $sql  = "SELECT id FROM schedules WHERE job_order_id = ? AND status_id IN ($open)";
        $args = [$jobOrderId];
        if ($onlyWorkerId) { $sql .= ' AND worker_user_id = ?'; $args[] = $onlyWorkerId; }
        $st = $pdo->prepare($sql);
        $st->execute($args);
        $n = 0;
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $vid) {
            $v = svLoad($pdo, (int)$vid);
            if (!$v) continue;
            $pdo->prepare("UPDATE schedules SET status_id = ?, prop_turn = NULL WHERE id = ?")->execute([SV_CANCELLED, $v['id']]);
            $n++;
            $label = svTypeLabel($v['visit_type']);
            if ($v['worker_user_id'] && svWorkerCanSee($v)) {
                svNotify($pdo, (int)$v['id'], 'visit_update', $label . ' cancelled', $workerText, (int)$v['worker_user_id'], false);
            }
            // The customer only hears about visits they were asked about
            if ($customerText && $v['visit_type'] === 'ocular' && !empty($v['auto_created'])) {
                svMailCustomer($pdo, (int)$v['id'], 'Your site visit is cancelled', [htmlspecialchars($customerText, ENT_QUOTES, 'UTF-8')]);
            }
        }
        return $n;
    } catch (Throwable $e) {
        error_log('[site-visits] cancel visits failed for job order ' . $jobOrderId . ': ' . $e->getMessage());
        return 0;
    }
}