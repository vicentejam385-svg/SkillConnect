<?php
// backend/lib/license_ai.php — checks a license/ID with Gemini Flash-Lite
// It does NOT try to detect forged/fake IDs. It checks that the file really is an ID document,
// reads the details, and compares them with the user's record in the database.

function licenseAiConfig(): array {
    $cfg = @include __DIR__ . '/../config/gemini.php';
    $cfg = is_array($cfg) ? $cfg : [];
    return [
        'api_key'                => trim($cfg['api_key'] ?? ''),
        'models'                 => array_values(array_unique(array_filter([
            trim($cfg['model'] ?? ''), 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite',
        ]))),
        'block_not_id'           => (bool)($cfg['block_not_id'] ?? true),
        'block_name_mismatch'    => (bool)($cfg['block_name_mismatch'] ?? true),
        'block_details_mismatch' => (bool)($cfg['block_details_mismatch'] ?? false),
        'block_expired'          => (bool)($cfg['block_expired'] ?? true),
        'block_no_expiry'        => (bool)($cfg['block_no_expiry'] ?? true),
        'allow_if_ai_down'       => (bool)($cfg['allow_if_ai_down'] ?? true),
        // Only these kinds of documents can be uploaded
        'accepted_categories'    => $cfg['accepted_categories'] ?? ['professional_license', 'trade_certificate'],
        // Documents with no expiry date (e.g. training certificates) are saved as "perks"
        'allow_perks'            => (bool)($cfg['allow_perks'] ?? true),
    ];
}

// ── Helpers ────────────────────────────────────────────────────
function laToday(): string {
    return (new DateTime('now', new DateTimeZone('Asia/Manila')))->format('Y-m-d');
}

// Any date text → YYYY-MM-DD, or '' if it can't be read
function laDate(?string $s): string {
    $s = trim((string)$s);
    if ($s === '') return '';
    if (preg_match('/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/', $s, $m)
        && checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
        return sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]);
    }
    if (preg_match('/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/', $s, $m)) {   // mm/dd/yyyy (PH style), else dd/mm/yyyy
        if (checkdate((int)$m[1], (int)$m[2], (int)$m[3])) return sprintf('%04d-%02d-%02d', $m[3], $m[1], $m[2]);
        if (checkdate((int)$m[2], (int)$m[1], (int)$m[3])) return sprintf('%04d-%02d-%02d', $m[3], $m[2], $m[1]);
    }
    if (!preg_match('/[A-Za-z]{3}/', $s)) return '';                         // bad numeric date
    $t = strtotime($s);                                                       // "MAY 12, 2027"
    return $t ? date('Y-m-d', $t) : '';
}

// "Dela Cruz, JOSÉ-Ñino" → "DELA CRUZ JOSE NINO"
function laNorm(?string $s): string {
    $s = mb_strtoupper((string)$s, 'UTF-8');
    $s = strtr($s, ['Ñ' => 'N', 'Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U']);
    $s = preg_replace('/[^A-Z0-9 ]+/', ' ', $s);
    return trim(preg_replace('/\s+/', ' ', $s));
}
function laTokens(?string $s): array {
    $n = laNorm($s);
    return $n === '' ? [] : explode(' ', $n);
}

function laSex(?string $s): string {
    $s = strtoupper(trim((string)$s));
    if ($s === '') return '';
    if ($s[0] === 'M') return 'male';
    if ($s[0] === 'F') return 'female';
    return '';
}

// ── Gemini call ────────────────────────────────────────────────
function geminiReadLicense(string $base64, string $mime, array $cfg): array {
    $prompt = <<<TXT
You are checking a file uploaded by a construction / skilled worker as proof of a WORK license or credential (mostly Philippine).
It may be a card, a paper certificate, a photo or a scan.

1. Decide if this is a real document of any kind (ID, license, certificate) — set "is_id_document".
   Say false for random photos, selfies, screenshots of plain text, blank pages, memes, receipts, school work, etc.
   Do NOT judge whether the document is fake or forged; only whether it is such a document.
   Then set "category" to exactly one of:
   - "professional_license": PRC Professional ID / license (engineers, architects, master plumbers, electricians, etc.)
   - "trade_certificate": TESDA National Certificate (NC I-IV), Certificate of Competency (COC), Certificate of Training,
     or another trade, skills or safety license/certificate (welding, electrical, BOSH/COSH, crane or heavy equipment operator, etc.)
   - "drivers_license": LTO Driver's License or Student Permit
   - "government_id": any other general ID (UMID, Passport, PhilSys National ID, Postal ID, voter's ID, company or school ID)
   - "other": a document that is none of the above
   - "not_a_document": not a document at all
2. Read the holder's details exactly as printed. Philippine IDs often print names as "LAST, FIRST MIDDLE".
3. Find the EXPIRY date ("Expiration Date", "Valid Until", "Valid Thru", "Validity", "Expiry"), not the issue or birth date.
   For a certificate that only says "valid for N years from <date>", compute the expiry date.
   If NO expiry or validity date is printed (common for training certificates), leave "expiry_date" empty
   and set "has_no_expiry" to true. Never use the issue, training or "given this" date as the expiry date.
4. Read every other detail printed on the card. Leave a field empty if it is not on the card. Do not guess.

Return ONLY this JSON:
{
  "is_id_document": true,
  "category": "professional_license, trade_certificate, drivers_license, government_id, other, or not_a_document",
  "not_id_reason": "",
  "document_type": "e.g. Driver's License, PRC ID - Electronics Engineer, TESDA NC II - Electrical Installation",
  "issuing_agency": "e.g. Land Transportation Office",
  "id_number": "",
  "readable": true,
  "full_name": "",
  "first_name": "",
  "middle_name": "",
  "last_name": "",
  "suffix": "",
  "birthdate": "YYYY-MM-DD or empty",
  "sex": "male, female, or empty",
  "nationality": "",
  "address": "",
  "issue_date": "YYYY-MM-DD or empty",
  "expiry_date": "YYYY-MM-DD or empty",
  "has_no_expiry": false,
  "other_details": "other printed details in one short line (restrictions, DL codes, blood type, height, weight, profession, conditions); empty if none"
}
TXT;

    if (!empty($cfg['services'])) {
        $prompt .= "\n\nThe company's services (and the professions for each) are:\n" . implode("\n", $cfg['service_lines'])
                 . "\nAlso add \"related_services\": a list of the services above (exact names) that this document"
                 . " qualifies the holder to work on. Use [] if none.";
    }

    $payload = json_encode([
        'contents' => [[
            'role'  => 'user',
            'parts' => [
                ['inline_data' => ['mime_type' => $mime, 'data' => $base64]],
                ['text' => $prompt],
            ],
        ]],
        'generationConfig' => [
            'responseMimeType' => 'application/json',
            'maxOutputTokens'  => 2048,
        ],
    ]);

    $lastError = 'No Gemini model available.';
    foreach ($cfg['models'] as $model) {
        $ch = curl_init('https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($model) . ':generateContent');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $payload,
            CURLOPT_TIMEOUT        => 60,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json', 'x-goog-api-key: ' . $cfg['api_key']],
        ]);
        $raw     = curl_exec($ch);
        $code    = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if ($curlErr) return ['ok' => false, 'error' => 'Could not reach Gemini: ' . $curlErr, 'model' => $model];

        $resp = json_decode((string)$raw, true);
        if ($code === 404) {                       // model retired / not found → try the next one
            $lastError = $resp['error']['message'] ?? "Model $model not found.";
            continue;
        }
        if ($code >= 400 || isset($resp['error'])) {
            error_log("Gemini error ($model): " . substr((string)$raw, 0, 1000));
            return ['ok' => false, 'error' => 'Gemini: ' . ($resp['error']['message'] ?? "HTTP $code"), 'model' => $model];
        }

        $text = '';
        foreach ($resp['candidates'][0]['content']['parts'] ?? [] as $p) {
            if (empty($p['thought']) && isset($p['text'])) $text .= $p['text'];
        }
        $text = trim(preg_replace('/```json|```/i', '', $text));
        $data = json_decode($text, true);
        if (!is_array($data) && preg_match('/\{.*\}/s', $text, $m)) $data = json_decode($m[0], true);
        if (!is_array($data)) {
            error_log("Gemini unreadable reply ($model): " . substr($text, 0, 1000));
            return ['ok' => false, 'error' => 'Gemini returned an unreadable answer.', 'model' => $model];
        }
        return ['ok' => true, 'data' => $data, 'model' => $model];
    }
    return ['ok' => false, 'error' => $lastError, 'model' => ''];
}

// ── Main check ─────────────────────────────────────────────────
// $user = row from `users` (SELECT *). Uses birthdate / gender columns only if they exist and are filled.
// $enteredExpiry = expiry date typed in the form ('' if none).
function verifyLicense(string $base64, string $mime, ?array $user, string $enteredExpiry = '', array $services = []): array {
    $cfg    = licenseAiConfig();
    // $services: [name => description] (or a plain list of names)
    $cfg['services'] = [];
    $cfg['service_lines'] = [];
    foreach ($services as $k => $v) {
        $name = trim(is_string($k) ? $k : (string)$v);
        if ($name === '') continue;
        $cfg['services'][] = $name;
        $cfg['service_lines'][] = '- ' . $name . (is_string($k) && trim((string)$v) !== '' ? ' (' . trim((string)$v) . ')' : '');
    }
    $result = [
        'status'      => 'unavailable',   // verified | review | rejected | unavailable
        'blocked'     => false,
        'message'     => '',
        'problems'    => [],
        'checked_at'  => date('c'),
        'model'       => '',
        'document_type' => '',
        'checks'      => ['document' => 'not_checked', 'name' => 'not_checked', 'birthdate' => 'not_checked',
                          'sex' => 'not_checked', 'expiry' => 'not_checked'],
        'read'        => ['name' => '', 'birthdate' => '', 'sex' => '', 'expiry_date' => ''],
        'days_left'   => null,
        'is_perk'     => false,   // true = no expiry date; saved as a perk / extra credential
    ];

    if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], true)) {
        $result['message'] = 'This file type cannot be checked by the AI.';
        $result['blocked'] = !$cfg['allow_if_ai_down'];
        return $result;
    }
    if ($cfg['api_key'] === '') {
        $result['message'] = 'Gemini API key is not configured (backend/config/gemini.php).';
        $result['blocked'] = !$cfg['allow_if_ai_down'];
        return $result;
    }

    $ai = geminiReadLicense($base64, $mime, $cfg);
    $result['model'] = $ai['model'] ?? '';
    if (!$ai['ok']) {
        $result['message'] = $ai['error'];
        $result['blocked'] = !$cfg['allow_if_ai_down'];
        return $result;
    }
    $d = $ai['data'];

    $isId = !empty($d['is_id_document']) && ($d['is_id_document'] === true || $d['is_id_document'] === 'true');
    $category = strtolower(trim((string)($d['category'] ?? '')));
    if ($category === 'not_a_document') $isId = false;
    $result['category'] = $category;
    // Services this credential is related to (only names from the company's list)
    $lower = array_map('strtolower', $cfg['services'] ?? []);
    $result['related_services'] = array_values(array_filter(
        array_map(fn($s) => trim((string)$s), (array)($d['related_services'] ?? [])),
        fn($s) => $s !== '' && in_array(strtolower($s), $lower, true)
    ));
    $result['document_type'] = (string)($d['document_type'] ?? '');
    $readName = trim((string)($d['full_name'] ?? ''));
    if ($readName === '') $readName = trim(implode(' ', array_filter([$d['first_name'] ?? '', $d['middle_name'] ?? '', $d['last_name'] ?? '', $d['suffix'] ?? ''])));
    $txt = fn($k) => mb_substr(trim((string)($d[$k] ?? '')), 0, 255);
    $result['read'] = [
        'name'           => $readName,
        'first_name'     => mb_substr(trim((string)($d['first_name']  ?? '')), 0, 100),
        'middle_name'    => mb_substr(trim((string)($d['middle_name'] ?? '')), 0, 100),
        'last_name'      => mb_substr(trim((string)($d['last_name']   ?? '')), 0, 100),
        'suffix'         => mb_substr(trim((string)($d['suffix']      ?? '')), 0, 20),
        'birthdate'      => laDate($d['birthdate'] ?? ''),
        'sex'            => laSex($d['sex'] ?? ''),
        'nationality'    => $txt('nationality'),
        'address'        => $txt('address'),
        'document_type'  => $txt('document_type'),
        'issuing_agency' => $txt('issuing_agency'),
        'id_number'      => $txt('id_number'),
        'issue_date'     => laDate($d['issue_date'] ?? ''),
        'expiry_date'    => laDate($d['expiry_date'] ?? ''),
        'other_details'  => mb_substr(trim((string)($d['other_details'] ?? '')), 0, 500),
    ];

    $blocked  = false;
    $review   = false;
    $problems = [];

    // 1. Is it an ID at all?
    if (!$isId) {
        $result['checks']['document'] = 'not_id';
        $reason = trim((string)($d['not_id_reason'] ?? ''));
        $problems[] = 'The file does not look like a license, certificate or ID' . ($reason ? " ($reason)" : '') . '.';
        $blocked = $blocked || $cfg['block_not_id'];
        $review  = true;
    } elseif (!in_array($category, $cfg['accepted_categories'], true)) {
        // A real document, but not a work license (e.g. driver's license, UMID, passport)
        $result['checks']['document'] = 'not_accepted';
        $label = trim((string)($d['document_type'] ?? '')) ?: 'This document';
        $problems[] = $label . ' is not accepted. Upload a PRC license, a TESDA NC/COC, or another trade or safety certificate.';
        $blocked = true;
        $review  = true;
    } else {
        $result['checks']['document'] = 'ok';
    }

    if ($isId) {
        // 2. Name
        if ($user) {
            $idTokens = array_unique(array_merge(
                laTokens($readName), laTokens($d['first_name'] ?? ''), laTokens($d['middle_name'] ?? ''), laTokens($d['last_name'] ?? '')
            ));
            $first = laTokens($user['first_name'] ?? '');
            $last  = laTokens($user['last_name'] ?? '');
            $missFirst = array_diff($first, $idTokens);
            $missLast  = array_diff($last, $idTokens);

            if ($idTokens === []) {
                $result['checks']['name'] = 'unreadable';
                $problems[] = 'The name on the ID could not be read.';
                $review = true;
            } elseif (!$missFirst && !$missLast) {
                $result['checks']['name'] = 'match';
            } elseif (!$missLast && count($missFirst) < count($first)) {
                $result['checks']['name'] = 'partial';        // e.g. "Juan Carlos" in DB, "Juan" on ID
                $review = true;
                $problems[] = 'The name only partly matches (ID shows "' . $readName . '").';
            } else {
                $result['checks']['name'] = 'mismatch';
                $dbName = trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? ''));
                $problems[] = 'The name on the ID ("' . $readName . '") does not match "' . $dbName . '".';
                $blocked = $blocked || $cfg['block_name_mismatch'];
                $review  = true;
            }

            // 3. Birthdate (only if the users table has it)
            $dbBirth = laDate($user['birthdate'] ?? $user['birth_date'] ?? '');
            if ($dbBirth !== '' && $result['read']['birthdate'] !== '') {
                if ($dbBirth === $result['read']['birthdate']) {
                    $result['checks']['birthdate'] = 'match';
                } else {
                    $result['checks']['birthdate'] = 'mismatch';
                    $problems[] = 'Birthdate on the ID (' . $result['read']['birthdate'] . ') does not match the record.';
                    $blocked = $blocked || $cfg['block_details_mismatch'];
                    $review  = true;
                }
            }

            // 4. Sex / gender (only if the users table has it)
            $dbSex = laSex($user['gender'] ?? $user['sex'] ?? '');
            if ($dbSex !== '' && $result['read']['sex'] !== '') {
                if ($dbSex === $result['read']['sex']) {
                    $result['checks']['sex'] = 'match';
                } else {
                    $result['checks']['sex'] = 'mismatch';
                    $problems[] = 'Sex on the ID (' . $result['read']['sex'] . ') does not match the record.';
                    $blocked = $blocked || $cfg['block_details_mismatch'];
                    $review  = true;
                }
            }
        }

        // 5. Expiry — only the date printed on the card counts (users can't type their own)
        $today    = laToday();
        $aiExpiry = $result['read']['expiry_date'];
        $entered  = laDate($enteredExpiry);

        $noExpiry = !empty($d['has_no_expiry']) || $category === 'trade_certificate';
        if ($aiExpiry === '' && $noExpiry && $cfg['allow_perks']) {
            // e.g. Certificate of Training: accepted, saved without an expiry date as a perk
            $result['checks']['expiry'] = 'no_expiry';
            $result['is_perk'] = true;
        } elseif ($aiExpiry === '') {
            $result['checks']['expiry'] = $noExpiry ? 'no_expiry' : 'not_found';
            $problems[] = $noExpiry
                ? 'This document has no expiry date. Upload a license or certificate that has one.'
                : 'No expiry date could be read from the ID. Upload a clearer photo.';
            $blocked = $blocked || $cfg['block_no_expiry'];
            $review  = true;
        } else {
            $days = (int)(new DateTime($today))->diff(new DateTime($aiExpiry))->format('%r%a');
            $result['days_left'] = $days;
            if ($days < 0) {
                $result['checks']['expiry'] = 'expired';
                $problems[] = 'The license expired on ' . $aiExpiry . '.';
                $blocked = $blocked || $cfg['block_expired'];
                $review  = true;
            } else {
                $result['checks']['expiry'] = 'valid';
                if ($days <= 30) $problems[] = "The license expires in $days day(s).";
            }
            if ($entered !== '' && $aiExpiry !== $entered) {
                $problems[] = "The expiry date on record ($entered) differs from the ID ($aiExpiry).";
                $review = true;
            }
        }
    }

    $result['problems'] = $problems;
    $result['blocked']  = $blocked;
    $result['status']   = $blocked ? 'rejected' : ($review ? 'review' : 'verified');
    $result['message']  = $problems ? implode(' ', $problems)
        : ($result['is_perk'] ? 'Accepted as a perk (this document has no expiry date).' : 'License looks valid and matches the user.');
    return $result;
}

// ── Duplicate check ────────────────────────────────────────────
// Same file again, or the same license (same number / type + expiry) already on file for this user.
// A newer copy of the same license with a LATER expiry date is a renewal and is allowed.
function licenseFindDuplicate(PDO $pdo, int $userId, array $v, string $fileHash): string {
    $stmt = $pdo->prepare("SELECT document_name, expiry_date, ai_scan_result FROM licenses WHERE user_id = ?");
    $stmt->execute([$userId]);

    $idNo   = laNorm($v['read']['id_number'] ?? '');
    $type   = laNorm($v['read']['document_type'] ?? ($v['document_type'] ?? ''));
    $expiry = $v['read']['expiry_date'] ?? '';

    foreach ($stmt->fetchAll() as $row) {
        $r = json_decode((string)($row['ai_scan_result'] ?? ''), true);
        if (!is_array($r)) continue;
        $name = $row['document_name'];

        if ($fileHash !== '' && ($r['file_hash'] ?? '') === $fileHash) {
            return "This exact file is already uploaded ($name).";
        }
        $rIdNo   = laNorm($r['read']['id_number'] ?? '');
        $rType   = laNorm($r['read']['document_type'] ?? ($r['document_type'] ?? ''));
        $rExpiry = (string)($row['expiry_date'] ?? '');
        $notNewer = $expiry === '' || $rExpiry === '' || $expiry <= $rExpiry;

        if ($idNo !== '' && $idNo === $rIdNo && $notNewer) {
            return "This license is already on file ($name). Upload it again only when it is renewed.";
        }
        if ($idNo === '' && $type !== '' && $type === $rType && $expiry !== '' && $expiry === $rExpiry) {
            return "This license is already on file ($name).";
        }
    }
    return '';
}

// Adds the duplicate result to a verification (marks it rejected if it is a duplicate)
function licenseApplyDuplicate(array $v, PDO $pdo, int $userId, string $fileHash): array {
    $v['file_hash'] = $fileHash;
    if (!in_array($v['status'] ?? '', ['verified', 'review', 'rejected'], true)) return $v;
    $dup = licenseFindDuplicate($pdo, $userId, $v, $fileHash);
    $v['checks']['duplicate'] = $dup === '' ? 'no' : 'yes';
    if ($dup !== '') {
        $v['problems'][] = $dup;
        $v['blocked']    = true;
        $v['status']     = 'rejected';
        $v['message']    = implode(' ', $v['problems']);
    }
    return $v;
}

/** Names of the company's services (specializations), for the AI to match credentials against */
function licenseServiceNames(PDO $pdo): array {
    // [name => description], e.g. "Electrical Installation" => "Electrical Engineer / Electrician"
    return $pdo->query("SELECT name, COALESCE(description, '') FROM specializations ORDER BY name")->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];
}