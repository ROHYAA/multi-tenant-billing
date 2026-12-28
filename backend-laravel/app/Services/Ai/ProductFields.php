<?php

namespace App\Services\Ai;

/** The fields AI may suggest, with their maximum lengths. Money, quantity and supplier are never AI-supplied. */
class ProductFields
{
    public const TEXT = [
        'brand' => 100,
        'model' => 150,
        'modelNumber' => 100,
        'category' => 100,
        'manufacturer' => 150,
        'ram' => 30,
        'storage' => 30,
        'colour' => 50,
        'variantLabel' => 100,
        'barcode' => 50,
        'imei1' => 20,
        'imei2' => 20,
        'description' => 500,
    ];

    public const MAX_SERIALS = 10;

    public const MAX_SERIAL_LENGTH = 100;
}
