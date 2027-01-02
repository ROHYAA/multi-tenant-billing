<?php

return [
    'login_max_attempts' => (int) env('AUTH_RATE_LIMIT_MAX', 5),
    'login_window_minutes' => (int) env('AUTH_RATE_LIMIT_WINDOW_MINUTES', 15),
    'cors_allowed_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env('CORS_ALLOWED_ORIGINS', 'http://localhost:4200'))
    ))),
    'monetization' => 'ads',
    // A tracked product is "low" at or below this count unless it has its own level.
    'low_stock_default' => (float) env('LOW_STOCK_DEFAULT', 5),
    'offer' => [
        'trial_days' => (int) env('SHOPLEDGER_TRIAL_DAYS', 0),
        'lifetime_inr' => (int) env('SHOPLEDGER_LIFETIME_INR', 0),
        'upi_id' => (string) env('SHOPLEDGER_UPI_ID', ''),
        'whatsapp' => (string) env('SHOPLEDGER_WHATSAPP', ''),
    ],
];
