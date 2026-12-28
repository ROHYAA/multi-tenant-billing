<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Product extends Model
{
    use Auditable, BelongsToShop;

    protected $guarded = ['id'];

    /** Present only for stock-tracked products. */
    public function variant(): HasOne
    {
        return $this->hasOne(ProductVariant::class);
    }

    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'tax_percentage' => 'decimal:2',
            'is_active' => 'boolean',
            'deleted' => 'boolean',
        ];
    }
}
