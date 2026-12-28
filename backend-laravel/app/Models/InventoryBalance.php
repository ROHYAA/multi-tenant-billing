<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class InventoryBalance extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];
}
