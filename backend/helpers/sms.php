<?php
// backend/helpers/sms.php
// Send one SMS through httpSMS (an Android phone is the gateway). Philippine numbers only.
//   smsSend('09171234567', 'Hello') → ['ok' => true] or ['ok' => false, 'error' => '…', 'skipped' => bool]
// Never throws: a failed SMS must never stop the main action.
if (is_file(__DIR__ . '/../config/httpsms.php')) {
    require_once __DIR__ . '/../config/httpsms.php';
}

/** "+639171234567" / "639171234567" / "09171234567" → "09171234567", or null if it isn't a PH mobile number. */
function smsNormalizeMobile(?string $mobile): ?string
{
    $digits = preg_replace('/\D+/', '', (string)$mobile);
    if (preg_match('/^639\d{9}$/', $digits)) return '0' . substr($digits, 2);
    if (preg_match('/^09\d{9}$/', $digits))  return $digits;
    return null;
}

function smsSend(string $mobile, string $message): array
{
    if (!defined('HTTPSMS_API_KEY') || HTTPSMS_API_KEY === '' || !defined('HTTPSMS_FROM') || HTTPSMS_FROM === '') {
        error_log("[SkillConnect DEV] SMS to {$mobile} skipped (httpSMS is not set up): {$message}");
        return ['ok' => false, 'skipped' => true, 'error' => 'SMS is not set up yet (no httpSMS API key).'];
    }
    $number = smsNormalizeMobile($mobile);
    if (!$number) return ['ok' => false, 'skipped' => true, 'error' => 'Not a valid PH mobile number.'];

    $to = '+63' . substr($number, 1);   // 09171234567 -> +639171234567

    try {
        $ch = curl_init('https://api.httpsms.com/v1/messages/send');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_TIMEOUT        => 10,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HTTPHEADER     => [
                'x-api-key: ' . HTTPSMS_API_KEY,
                'Content-Type: application/json',
                'Accept: application/json',
            ],
            CURLOPT_POSTFIELDS     => json_encode(['from' => HTTPSMS_FROM, 'to' => $to, 'content' => $message]),
        ]);
        $response = curl_exec($ch);
        $http     = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr  = curl_error($ch);
        curl_close($ch);

        $json = json_decode((string)$response, true);
        // httpSMS answers 202 (accepted) and the Android phone sends the text a moment later
        if ($http >= 200 && $http < 300 && is_array($json) && strtolower((string)($json['status'] ?? '')) !== 'error') {
            return ['ok' => true, 'message_id' => $json['data']['id'] ?? null];
        }

        $err = $curlErr ?: (is_array($json) ? (string)($json['message'] ?? '') : '');
        if (!$err) $err = 'HTTP ' . $http;
        error_log("[SkillConnect] SMS failed. HTTP {$http} | {$err} | response: {$response}");
        return ['ok' => false, 'skipped' => false, 'error' => substr($err, 0, 250)];
    } catch (Throwable $e) {
        error_log('[SkillConnect] SMS error: ' . $e->getMessage());
        return ['ok' => false, 'skipped' => false, 'error' => 'Could not reach the SMS gateway.'];
    }
}