<?php
// backend/helpers/site-visit-checkin.php
// Proof of a site visit: worker check-in (photo + note), the customer's answer, and Missed visits.
require_once __DIR__ . '/site-visits.php';

const SV_CHECKIN_EARLY_MIN = 60;   // the worker can check in from 1 hour before the visit starts

/**
 * Extra fields for a visit row (from schedules/list.php):
 *   checked_in, missed, can_check_in, can_confirm, checkin_window_open
 * A visit is Missed when the date was agreed, it's still open, and the visit time ended with no check-in.
 */
function vcState(array $v, ?string $now = null): array
{
    $now     = $now ?: jobOrderNow();
    $agreed  = ($v['prop_turn'] ?? null) === null;
    $open    = in_array((int)$v['status_id'], [SV_SCHEDULED, SV_IN_PROGRESS], true);
    $checked = !empty($v['checkin_at']);
    $start   = (string)$v['start_time'];
    $end     = (string)$v['end_time'];
    $from    = (new DateTime($start, jobOrderTz()))->modify('-' . SV_CHECKIN_EARLY_MIN . ' minutes')->format('Y-m-d H:i:s');
    $ended   = $end < $now;
    $done    = (int)$v['status_id'] === SV_COMPLETE;

    return [
        'checked_in'   => $checked,
        'missed'       => $agreed && $open && !$checked && $ended,
        'can_check_in' => $agreed && $open && !$checked && $now >= $from && !$ended,
        // The customer is asked once the worker checked in, or once the visit time is over
        'can_confirm'  => $agreed && ($open || $done) && empty($v['customer_answer']) && ($checked || $ended),
    ];
}