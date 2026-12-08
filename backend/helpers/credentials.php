<?php
// backend/helpers/credentials.php
// A worker can take a job OUTSIDE their specialization when they have a valid license or
// certificate related to the job's service (e.g. TESDA NC II Electrical → Electrical jobs).
//
// A credential counts when:
//   - it was checked by the AI (ai_scan_result status "verified" or "review")
//   - it has not expired (or has no expiry date = perk)
//   - it is related to the service: the AI listed the service in "related_services",
//     or the document name contains a word for that service (for older uploads)

/** Word groups that mean the same trade */
function credSynonyms(): array
{
    return [
        ['electric', 'electrician', 'eim', 'wiring'],
        ['plumb'],
        ['carpent', 'joiner', 'furniture'],
        ['mason', 'concrete', 'bricklay'],
        ['weld', 'smaw', 'gmaw', 'gtaw', 'fcaw', 'fabricat'],
        ['paint'],
        ['tile', 'tiling'],
        ['aircon', 'air con', 'refrigeration', 'racs', 'hvac'],
        ['roof'],
        ['steel', 'rebar'],
        ['scaffold'],
        ['heavy equipment', 'crane', 'backhoe', 'excavator', 'forklift'],
    ];
}

function credNorm(string $s): string
{
    return trim(preg_replace('/\s+/', ' ', strtolower(preg_replace('/[^a-z0-9 ]+/i', ' ', $s))));
}

/** Words to look for in a credential for this service.
 *  $professions = the specialization's description, e.g. "Electrical Engineer / Electrician" */
function credServiceKeys(string $service, string $professions = ''): array
{
    $n = credNorm($service);
    $keys = [];
    // Each profession in the description, e.g. "civil engineer", "electrician", "interior designer"
    foreach (explode('/', $professions) as $p) {
        $p = credNorm($p);
        if (strlen($p) >= 4) $keys[] = $p;
    }
    foreach (credSynonyms() as $group) {
        foreach ($group as $w) {
            if (str_contains($n, $w)) { $keys = array_merge($keys, $group); break; }
        }
    }
    if (!$keys) {   // nothing else known: use the start of each word, e.g. "Landscaping" → "lands"
        $stop = ['service', 'services', 'works', 'work', 'repair', 'repairs', 'installation', 'maintenance', 'general', 'other'];
        foreach (explode(' ', $n) as $w) {
            if (strlen($w) >= 5 && !in_array($w, $stop, true)) $keys[] = substr($w, 0, 5);
        }
    }
    return array_values(array_unique($keys));
}

/** Is this AI scan result related to the service? */
function credIsRelated(array $scan, string $service, string $professions = ''): bool
{
    $want = strtolower(trim($service));
    if ($want === '') return false;
    foreach ((array)($scan['related_services'] ?? []) as $s) {
        if (strtolower(trim((string)$s)) === $want) return true;
    }
    $text = credNorm(($scan['read']['document_type'] ?? '') . ' ' . ($scan['document_type'] ?? '') . ' ' . ($scan['read']['other_details'] ?? ''));
    foreach (credServiceKeys($service, $professions) as $k) {
        if ($k !== '' && str_contains($text, $k)) return true;
    }
    return false;
}

/** [worker id => credential name] for workers with a valid credential related to the service */
function credQualifiedWorkers(PDO $pdo, string $service): array
{
    static $cache = [];
    $service = trim($service);
    if ($service === '') return [];
    if (isset($cache[$service])) return $cache[$service];

    $today = (new DateTime('now', new DateTimeZone('Asia/Manila')))->format('Y-m-d');
    $d = $pdo->prepare("SELECT description FROM specializations WHERE name = ? LIMIT 1");
    $d->execute([$service]);
    $professions = (string)($d->fetchColumn() ?: '');
    $st = $pdo->prepare("SELECT user_id, document_name, ai_scan_result FROM licenses
                         WHERE ai_scan_result IS NOT NULL AND (expiry_date IS NULL OR expiry_date >= ?)");
    $st->execute([$today]);

    $out = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $scan = json_decode((string)$r['ai_scan_result'], true);
        if (!is_array($scan) || !in_array($scan['status'] ?? '', ['verified', 'review'], true)) continue;
        if (!credIsRelated($scan, $service, $professions)) continue;
        $wid = (int)$r['user_id'];
        if (!isset($out[$wid])) {
            $out[$wid] = ($scan['read']['document_type'] ?? '') ?: (($scan['document_type'] ?? '') ?: $r['document_name']);
        }
    }
    return $cache[$service] = $out;
}