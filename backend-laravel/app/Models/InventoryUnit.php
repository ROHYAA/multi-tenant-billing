<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class InventoryUnit extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    /** What a person reads off the box or phone to tell units apart. */
    public function label(): string
    {
        return $this->imei1 ? "IMEI {$this->imei1}" : ($this->imei2 ? "IMEI {$this->imei2}" : "S/N {$this->serial_number}");
    }
}
