<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Null means the shop-wide default (config shopledger.low_stock_default).
        Schema::table('product_variants', fn (Blueprint $t) => $t->decimal('reorder_level', 12, 2)->nullable());
    }

    public function down(): void
    {
        Schema::table('product_variants', fn (Blueprint $t) => $t->dropColumn('reorder_level'));
    }
};
