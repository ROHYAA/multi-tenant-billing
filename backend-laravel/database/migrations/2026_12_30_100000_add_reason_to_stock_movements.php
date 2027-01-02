<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('stock_movements', function (Blueprint $t) {
            $t->string('reason')->nullable();
            // Set on user-entered corrections, so a double click or retry applies once.
            $t->string('client_key', 36)->nullable();
            $t->unique(['shop_id', 'client_key']);
        });
    }

    public function down(): void
    {
        Schema::table('stock_movements', function (Blueprint $t) {
            $t->dropUnique(['shop_id', 'client_key']);
            $t->dropColumn(['reason', 'client_key']);
        });
    }
};
