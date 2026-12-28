<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AiStockAnalysisService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class AiStockController extends Controller
{
    public function __construct(private AiStockAnalysisService $analysis) {}

    public function analyze(Request $request)
    {
        $data = $request->validate([
            'images' => ['required', 'array', 'min:1', 'max:'.(int) config('services.gemini.max_images')],
            'images.*' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp', 'max:'.(int) config('services.gemini.max_image_kb')],
        ]);

        return ApiResponse::success($this->analysis->analyze(array_values($data['images'])), 'Analysis complete');
    }
}
