<?php
// backend/helpers/browser-lock.php
// Recognizes a browser on the server (no cookie / storage needed), so a
// sign-in lock can't be skipped by refreshing, using incognito or clearing data.

/**
 * One ID per DEVICE: browser type + version, language, and the device signature the login page
 * sends (screen, graphics card, CPU cores, time zone; utils/deviceSig.js). The signature is the
 * same in normal and incognito windows of one device, and different on other phones/computers,
 * so a lock stays on the device where the wrong passwords were typed.
 * Older pages that don't send a signature fall back to the network address.
 */
function browserFingerprint(?string $sig = null): string {
    $ua   = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400);
    $lang = substr((string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''), 0, 100);
    $sig  = preg_match('/^[A-Za-z0-9]{6,64}$/', (string)$sig) ? (string)$sig : '';
    $tail = $sig !== '' ? 'dev:' . $sig : 'ip:' . (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    return 'fp-' . substr(hash('sha256', $ua . '|' . $lang . '|' . $tail), 0, 60);
}

/** Unix time until which this browser is locked, or null. */
function browserLockedUntil(PDO $pdo, string $device): ?int {
    $now = (new DateTime('now', new DateTimeZone('Asia/Manila')))->format('Y-m-d H:i:s');
    $st  = $pdo->prepare("SELECT MAX(locked_until) FROM login_attempts WHERE device_id = ? AND locked_until > ?");
    $st->execute([$device, $now]);
    $v = $st->fetchColumn();
    return $v ? (new DateTime($v, new DateTimeZone('Asia/Manila')))->getTimestamp() : null;
}