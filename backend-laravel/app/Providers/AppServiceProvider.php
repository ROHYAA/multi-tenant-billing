<?php

namespace App\Providers;

use App\Services\Ai\GeminiProductImageAnalyzer;
use App\Services\Ai\ProductImageAnalyzer;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->bind(ProductImageAnalyzer::class, GeminiProductImageAnalyzer::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        //
    }
}
