<?php
// backend/api/auth/session-check.php
// GET — is this sign-in still the active one? Asked every ~20 seconds by the app.
// If another device signed in to the same account, requireAuth() answers
// 401 { code: "session_replaced" } and the app signs this device out.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';

handleCors();
header('Content-Type: application/json');
header('Cache-Control: no-store');

requireAuth();
echo json_encode(['success' => true]);