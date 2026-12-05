<?php
// backend/api/auth/lock-status.php
// GET ?sig=<device signature> — is THIS device locked from signing in? (asked by the login page on load)
// Reply: { success, locked, locked_until (unix seconds), retry_after (seconds) }
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../helpers/browser-lock.php';

handleCors();
header('Content-Type: application/json');
header('Cache-Control: no-store');

try {
    $pdo   = getDB();
    $until = browserLockedUntil($pdo, browserFingerprint($_GET['sig'] ?? null));
    $now   = time();
    $locked = $until && $until > $now;
    echo json_encode([
        'success'      => true,
        'locked'       => (bool)$locked,
        'locked_until' => $locked ? $until : null,
        'retry_after'  => $locked ? $until - $now : 0,
    ]);
} catch (Throwable $e) {
    error_log('[SkillConnect] lock-status: ' . $e->getMessage());
    echo json_encode(['success' => true, 'locked' => false, 'locked_until' => null, 'retry_after' => 0]);
}