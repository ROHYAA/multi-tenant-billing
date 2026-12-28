<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class StockReceipt extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['purchase_date' => 'date'];
}
