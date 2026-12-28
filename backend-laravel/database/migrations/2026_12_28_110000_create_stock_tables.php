<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stock layer. Products without a product_variants row are untracked and behave as before.
 * Composite (shop_id, parent_id) foreign keys stop one shop's rows pointing at another's.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['products', 'bill_items'] as $existing) {
            Schema::table($existing, fn (Blueprint $t) => $t->unique(['shop_id', 'id']));
        }
        Schema::table('bill_items', fn (Blueprint $t) => $t->unsignedBigInteger('inventory_unit_id')->nullable());

        Schema::create('product_families', function (Blueprint $t) {
            $this->base($t);
            $t->string('display_name');
            $t->string('brand', 100)->nullable();
            $t->string('model_name', 150)->nullable();
            $t->string('model_number', 100)->nullable();
            $t->string('category', 100)->nullable();
            $t->string('manufacturer', 150)->nullable();
            $t->index(['shop_id', 'brand', 'model_name']);
        });

        Schema::create('product_variants', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('product_id');
            $t->unsignedBigInteger('family_id')->nullable();
            $t->string('ram', 30)->nullable();
            $t->string('storage', 30)->nullable();
            $t->string('colour', 50)->nullable();
            $t->string('variant_label', 100)->nullable();
            $t->string('barcode', 50)->nullable();
            $t->string('tracking_mode', 20);
            $t->unique(['shop_id', 'product_id']);
            $this->sameShop($t, 'product_id', 'products');
            $this->sameShop($t, 'family_id', 'product_families');
        });

        Schema::create('stock_receipts', function (Blueprint $t) {
            $this->base($t);
            $t->string('receipt_number', 50);
            $t->string('supplier_name')->nullable();
            $t->string('supplier_invoice_number', 100)->nullable();
            $t->date('purchase_date');
            $t->string('status', 20);
            $t->uuid('idempotency_key');
            $t->string('request_hash', 64);
            $t->unsignedBigInteger('created_by')->nullable();
            $t->unique(['shop_id', 'receipt_number']);
            $t->unique(['shop_id', 'idempotency_key']);
        });

        Schema::create('stock_receipt_lines', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('receipt_id');
            $t->unsignedBigInteger('product_variant_id');
            $t->decimal('quantity_received', 12, 2);
            $t->decimal('purchase_unit_cost', 12, 2);
            $t->decimal('line_cost_snapshot', 14, 2);
            $this->sameShop($t, 'receipt_id', 'stock_receipts');
            $this->sameShop($t, 'product_variant_id', 'product_variants');
        });

        Schema::create('inventory_balances', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('product_variant_id');
            $t->decimal('quantity_on_hand', 12, 2)->default(0);
            $t->unique(['shop_id', 'product_variant_id']);
            $this->sameShop($t, 'product_variant_id', 'product_variants');
        });

        Schema::create('inventory_units', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('product_variant_id');
            $t->unsignedBigInteger('receipt_line_id');
            $t->string('status', 20);
            $t->string('imei1', 20)->nullable();
            $t->string('imei2', 20)->nullable();
            $t->string('serial_number', 100)->nullable();
            $t->index(['shop_id', 'product_variant_id', 'status']);
            $this->sameShop($t, 'product_variant_id', 'product_variants');
            $this->sameShop($t, 'receipt_line_id', 'stock_receipt_lines');
        });

        // One row per IMEI/serial of a unit: the database rejects the same number twice in a shop.
        Schema::create('inventory_identifiers', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('inventory_unit_id');
            $t->string('identifier_type', 10);
            $t->string('normalized_value', 100);
            $t->unique(['shop_id', 'identifier_type', 'normalized_value'], 'inventory_identifiers_value_unique');
            $this->sameShop($t, 'inventory_unit_id', 'inventory_units');
        });

        // Append-only ledger.
        Schema::create('stock_movements', function (Blueprint $t) {
            $this->base($t);
            $t->unsignedBigInteger('product_variant_id');
            $t->unsignedBigInteger('receipt_line_id')->nullable();
            $t->unsignedBigInteger('inventory_unit_id')->nullable();
            $t->unsignedBigInteger('bill_item_id')->nullable();
            $t->string('movement_type', 20);
            $t->decimal('quantity_delta', 12, 2);
            $t->unsignedBigInteger('reversal_of_id')->nullable();
            $t->unsignedBigInteger('created_by')->nullable();
            $t->index(['shop_id', 'product_variant_id', 'created_at']);
            $t->index(['shop_id', 'bill_item_id']);
            $this->sameShop($t, 'product_variant_id', 'product_variants');
            $this->sameShop($t, 'receipt_line_id', 'stock_receipt_lines');
            $this->sameShop($t, 'inventory_unit_id', 'inventory_units');
            $this->sameShop($t, 'bill_item_id', 'bill_items');
            $this->sameShop($t, 'reversal_of_id', 'stock_movements');
        });

        Schema::table('ai_stock_analyses', fn (Blueprint $t) => $t->unsignedBigInteger('stock_receipt_id')->nullable());
    }

    public function down(): void
    {
        if (Schema::hasTable('stock_movements') && \Illuminate\Support\Facades\DB::table('stock_movements')->exists()) {
            throw new RuntimeException('Stock history exists. Write a forward migration instead of rolling back.');
        }
        Schema::table('ai_stock_analyses', fn (Blueprint $t) => $t->dropColumn('stock_receipt_id'));
        foreach ([
            'stock_movements', 'inventory_identifiers', 'inventory_units', 'inventory_balances',
            'stock_receipt_lines', 'stock_receipts', 'product_variants', 'product_families',
        ] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('bill_items', fn (Blueprint $t) => $t->dropColumn('inventory_unit_id'));
        foreach (['products', 'bill_items'] as $existing) {
            Schema::table($existing, fn (Blueprint $t) => $t->dropUnique(['shop_id', 'id']));
        }
    }

    private function base(Blueprint $t): void
    {
        $t->id();
        $t->foreignId('shop_id')->constrained('shops')->cascadeOnDelete();
        $t->timestamp('created_at', 6)->useCurrent();
        $t->timestamp('updated_at', 6)->useCurrent();
        $t->unique(['shop_id', 'id']);
    }

    private function sameShop(Blueprint $t, string $column, string $table): void
    {
        $t->foreign(['shop_id', $column])->references(['shop_id', 'id'])->on($table);
    }
};
