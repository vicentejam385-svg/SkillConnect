<?php
// backend/api/inquiries/create.php
// Inquiries sent by the customer (website or customer account) need an email and a mobile number:
// the customer gets a "we received your inquiry" SMS and an email with Yes, proceed / No, cancel buttons.
//
// One open inquiry per person (open = not Won / Lost):
//   - Landing page (not signed in): same email OR same mobile as an open inquiry -> blocked,
//     nothing saved, no email / SMS. Email or mobile of an existing customer account ->
//     "please sign in". Same first + last name only -> saved, marked "possible duplicate".
//   - Signed-in customer (My inquiries): may send several inquiries (e.g. different services).
//   - Admin: any match (email, mobile or name) -> warning first (409 possible_duplicate);
//     the admin can send again with confirm_duplicate = true to save it anyway (marked "possible duplicate").
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-confirm.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';   // walk-ins: ocular visit right away

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$pdo  = getDB();
$data = json_decode(file_get_contents('php://input'), true) ?? [];

// If a logged-in client is submitting, link the inquiry to their account
$linkedUserId = null;
$hdr = $_SERVER['HTTP_AUTHORIZATION']
    ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
    ?? (function_exists('apache_request_headers') ? (apache_request_headers()['Authorization'] ?? '') : '');
$adminTok = null;
if (str_starts_with($hdr, 'Bearer ')) {
    $tok = jwtVerify(substr($hdr, 7));
    if ($tok && ($tok['role'] ?? '') === 'client') $linkedUserId = (int)$tok['sub'];
    if ($tok && isAdminUser($tok)) $adminTok = $tok;
}

// Online (website / customer account) or walk-in (entered by the admin)
$source = ($adminTok && ($data['source'] ?? '') === 'walk_in') ? 'walk_in' : 'online';

// Use given status only if it is a real status for this entity, else use the default
function resolveStatus(PDO $pdo, $given, string $entity, int $default): int {
    if (empty($given)) return $default;
    $s = $pdo->prepare('SELECT id FROM statuses WHERE id = ? AND entity = ?');
    $s->execute([(int)$given, $entity]);
    return $s->fetchColumn() ? (int)$given : $default;
}

// ── 1. Required fields ────────────────────────────────────────────────────────
if (empty(trim($data['first_name'] ?? ''))) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'First name is required.']);
    exit;
}
if (empty(trim($data['last_name'] ?? ''))) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Last name is required.']);
    exit;
}
if (empty(trim($data['reason'] ?? ''))) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Please choose a service.']);
    exit;
}
// The service must be one of the specializations (no more "Other")
$svc = $pdo->prepare('SELECT name FROM specializations WHERE name = ? LIMIT 1');
$svc->execute([trim($data['reason'])]);
$svcName = $svc->fetchColumn();
if (!$svcName) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Please choose a service from the list.']);
    exit;
}
$data['reason'] = $svcName; // same spelling as the specialization, so job offers match

// Sent by the customer (website or customer account): email and mobile are required,
// because we send the "inquiry received" SMS and email there. Inquiries the admin types in are not affected.
$customerSent = ($source === 'online' && !$adminTok);
if ($customerSent) {
    if (empty(trim($data['email'] ?? ''))) {
        http_response_code(422);
        echo json_encode(['success' => false, 'error' => 'Email address is required.']);
        exit;
    }
    if (empty(trim($data['mobile'] ?? ''))) {
        http_response_code(422);
        echo json_encode(['success' => false, 'error' => 'Mobile number is required.']);
        exit;
    }
}

// ── 2. RegEx validation ───────────────────────────────────────────────────────
$nameRegex   = '/^[A-Za-zÀ-ÖØ-öø-ÿ\s\'\-\.]{1,100}$/u';
$mobileRegex = '/^(\+639\d{9}|09\d{9})$/';
$emailRegex  = '/^[^\s@]+@[^\s@]+\.[^\s@]+$/';

if (!preg_match($nameRegex, trim($data['first_name']))) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'First name contains invalid characters.']);
    exit;
}
if (!preg_match($nameRegex, trim($data['last_name']))) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Last name contains invalid characters.']);
    exit;
}
// Middle name is optional; if given it follows the same rules as the other names
$middleName = trim(preg_replace('/\s+/', ' ', (string)($data['middle_name'] ?? '')));
if ($middleName !== '' && !preg_match($nameRegex, $middleName)) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Middle name contains invalid characters.']);
    exit;
}
// Names must contain letters, not only spaces / dots / hyphens
foreach (['First name' => $data['first_name'], 'Last name' => $data['last_name'], 'Middle name' => $middleName] as $lbl => $v) {
    if (trim($v) !== '' && !preg_match('/\p{L}.*\p{L}/u', $v)) {
        http_response_code(422);
        echo json_encode(['success' => false, 'error' => $lbl . ' must have at least 2 letters.']);
        exit;
    }
}
if (!empty($data['mobile'])) $data['mobile'] = preg_replace('/[\s\-]+/', '', trim($data['mobile']));
if (!empty($data['mobile']) && !preg_match($mobileRegex, $data['mobile'])) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Enter a valid PH mobile number (e.g. +639XXXXXXXXX or 09XXXXXXXXX).']);
    exit;
}
if (!empty($data['email']) && !preg_match($emailRegex, $data['email'])) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Invalid email format.']);
    exit;
}

// ── 3. One open inquiry per person ────────────────────────────────────────────
$email   = strtolower(trim((string)($data['email'] ?? '')));
$mobile  = trim((string)($data['mobile'] ?? ''));
$mobile10 = strlen(preg_replace('/\D/', '', $mobile)) >= 10 ? substr(preg_replace('/\D/', '', $mobile), -10) : '';
// First word of the first name (the admin form adds the middle initial, e.g. "Juan A.")
$first1  = strtolower(strtok(trim($data['first_name']), ' ') ?: '');
$last    = strtolower(trim($data['last_name']));
$lastKey = strtolower(preg_replace('/\s+(jr|sr|ii|iii|iv)\.?$/i', '', $last));

function dupJson(int $code, array $body): void {
    http_response_code($code);
    echo json_encode(array_merge(['success' => false], $body));
    exit;
}

$duplicateOf = null;
try {
    $openSql = "SELECT id, inquiry_code, reason, first_name, last_name, email, mobile
                FROM inquiries
                WHERE status_id NOT IN (9, 10)";
    $match   = null; $matchBy = null;

    // Same email or same mobile.
    // The "is it empty" checks are done here in PHP, not in SQL: comparing a value with '' in SQL
    // fails on the live server ("Illegal mix of collations").
    $contactConds = []; $contactArgs = [];
    if ($email !== '')    { $contactConds[] = "LOWER(TRIM(email)) = ?"; $contactArgs[] = $email; }
    if ($mobile10 !== '') { $contactConds[] = "RIGHT(REPLACE(REPLACE(REPLACE(mobile, ' ', ''), '-', ''), '+', ''), 10) = ?"; $contactArgs[] = $mobile10; }
    $contactWhere = $contactConds ? '(' . implode(' OR ', $contactConds) . ')' : '';

    if ($contactWhere) {
        $st = $pdo->prepare($openSql . " AND $contactWhere ORDER BY id DESC LIMIT 1");
        $st->execute($contactArgs);
        if ($r = $st->fetch(PDO::FETCH_ASSOC)) { $match = $r; $matchBy = 'contact'; }
    }
    // Same first + last name
    if (!$match && $first1 !== '' && $lastKey !== '') {
        $st = $pdo->prepare($openSql . " AND LOWER(SUBSTRING_INDEX(TRIM(first_name), ' ', 1)) = ?
                                       AND LOWER(TRIM(last_name)) IN (?, ?)
                                     ORDER BY id DESC LIMIT 1");
        $st->execute([$first1, $last, $lastKey]);
        if ($r = $st->fetch(PDO::FETCH_ASSOC)) { $match = $r; $matchBy = 'name'; }
    }

    $info = $match ? [
        'id'     => (int)$match['id'],
        'code'   => $match['inquiry_code'],
        'name'   => trim($match['first_name'] . ' ' . $match['last_name']),
        'reason' => $match['reason'],
        'by'     => $matchBy,
    ] : null;

    if ($customerSent && $linkedUserId) {
        // Signed-in customer: several inquiries are allowed, no check
    } elseif ($customerSent) {
        // Landing page: same email or mobile as an open inquiry -> blocked (nothing saved, nothing sent)
        if ($match && $matchBy === 'contact') {
            dupJson(409, [
                'code'  => 'open_inquiry',
                'error' => "You already have an inquiry in progress ({$match['inquiry_code']} – {$match['reason']}). "
                         . "We'll contact you soon, so there's no need to send another one.",
                'duplicate' => ['code' => $match['inquiry_code'], 'reason' => $match['reason']],
            ]);
        }
        // Email or mobile already used by a customer account -> sign in first
        if ($contactWhere) {
            $st = $pdo->prepare("SELECT id FROM users WHERE type = 'client' AND $contactWhere LIMIT 1");
            $st->execute($contactArgs);
            if ($st->fetchColumn()) {
                dupJson(409, [
                    'code'  => 'has_account',
                    'error' => 'You already have a SkillConnect account. Please sign in to send a new inquiry.',
                ]);
            }
        }
        // Same name only -> accepted, marked as a possible duplicate for the admin
        if ($match && $matchBy === 'name') $duplicateOf = (int)$match['id'];
    } elseif ($match) {
        // Admin: warn first, save only after confirming
        if (empty($data['confirm_duplicate'])) {
            dupJson(409, [
                'code'      => 'possible_duplicate',
                'error'     => "{$info['name']} already has {$info['code']} open ({$info['reason']}).",
                'duplicate' => $info,
            ]);
        }
        $duplicateOf = (int)$match['id'];
    }
} catch (Throwable $e) {
    error_log('Inquiry duplicate check failed: ' . $e->getMessage());   // never block because of the check itself
}

// ── Insert (inquiry_code is set automatically by the database trigger) ───────
try {
    $stmt = $pdo->prepare("
        INSERT INTO inquiries
            (user_id, first_name, middle_name, last_name, email, address, phone, mobile, description, reason, status_id, source, duplicate_of)
        VALUES
            (:user_id, :first_name, :middle_name, :last_name, :email, :address, :phone, :mobile, :description, :reason, :status_id, :source, :duplicate_of)
    ");

    $stmt->execute([
        ':first_name'  => trim($data['first_name']),
        ':middle_name' => $middleName !== '' ? $middleName : null,
        ':last_name'   => trim($data['last_name']),
        ':email'       => !empty($data['email'])       ? trim($data['email'])       : null,
        ':address'     => !empty($data['address'])     ? trim($data['address'])     : null,
        ':phone'       => !empty($data['phone'])       ? trim($data['phone'])       : null,
        ':mobile'      => !empty($data['mobile'])      ? trim($data['mobile'])      : null,
        ':description' => !empty($data['description']) ? trim($data['description']) : null,
        ':reason'      => trim($data['reason']),
        ':status_id'   => resolveStatus($pdo, $data['status_id'] ?? null, 'inquiry', 8), // 8 = New
        ':user_id'     => $linkedUserId,
        ':source'      => $source,
        ':duplicate_of'=> $duplicateOf,
    ]);

    $inqId = (int)$pdo->lastInsertId();

    $rowStmt = $pdo->prepare(
        "SELECT i.*, i.user_id AS contact_id,
                CONCAT_WS(' ', i.first_name, NULLIF(i.middle_name, ''), i.last_name) AS full_name,
                s.label AS status
         FROM inquiries i LEFT JOIN statuses s ON s.id = i.status_id
         WHERE i.id = ?"
    );
    $rowStmt->execute([$inqId]);

    $inquiry = $rowStmt->fetch();

    $who = trim($data['first_name']) . ' ' . trim($data['last_name']);
    $entry = [
        'action'        => 'CREATE',
        'module'        => 'Inquiries',
        'description'   => ($source === 'walk_in' ? 'Added a walk-in inquiry for ' . $who : 'Submitted a new inquiry')
                           . ' (' . trim($data['reason']) . ')'
                           . ($duplicateOf ? ' — possible duplicate of inquiry #' . $duplicateOf : ''),
        'target_type'   => 'inquiry',
        'target_id'     => $inqId,
        'target_label'  => $inquiry['inquiry_code'] ?? ('Inquiry #' . $inqId),
        'status'        => 'success',
    ];
    auditLog($adminTok
        ? array_merge(auditActor($adminTok), $entry)
        : array_merge([
            'actor_user_id' => $linkedUserId,
            'actor_name'    => $who,
            'actor_type'    => $linkedUserId ? 'client' : 'guest',
          ], $entry));

    // Sent by the customer: "we received your inquiry" SMS + email with the Proceed / Cancel buttons
    $notify = null;
    $ocular = null;
    if ($customerSent) {
        $notify = inquiryNotifyReceived($pdo, $inqId);
    } elseif ($source === 'walk_in') {
        // Walk-in: the client is at the office, so there is no first email. The ocular visit is booked now
        // and the client gets the date by email + SMS.
        $ocular = inquiryStartOcular($pdo, $inqId, false, $adminTok ? auditActor($adminTok) : null);
    }
    unset($inquiry['respond_token_hash']);

    http_response_code(201);
    echo json_encode([
        'success' => true,
        'message' => $notify && $notify['email'] === 'sent'
            ? 'Inquiry submitted. We sent a confirmation to your email and mobile number.'
            : ($ocular && $ocular['ok']
                ? 'Walk-in inquiry saved. Ocular visit booked on ' . svFmtDay($ocular['date']) . '. Assign a worker in Site visits.'
                : 'Inquiry submitted successfully.'),
        'ocular'  => $ocular,
        'inquiry' => $inquiry,
        'notify'  => $notify,
    ]);

} catch (PDOException $e) {
    error_log('Inquiry create failed: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}