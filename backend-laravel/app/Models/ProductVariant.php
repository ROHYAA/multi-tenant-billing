<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;

class ProductVariant extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    public function reorderLevel(): float
    {
        return (float) ($this->reorder_level ?? config('shopledger.low_stock_default'));
    }

    public function balance(): HasOne
    {
        return $this->hasOne(InventoryBalance::class, 'product_variant_id');
    }
}
