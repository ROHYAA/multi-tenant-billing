<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AiStockAnalysis;
use App\Models\Shop;
use App\Services\Ai\AnalyzerException;
use App\Services\Ai\ProductFields;
use App\Services\Ai\ProductImageAnalyzer;
use App\Support\ShopContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/** Turns packaging photos into an editable draft. Writes only usage metadata, never products or stock. */
class AiStockAnalysisService
{
    /** Fields below this confidence are flagged for the user to check. */
    private const CONFIDENT = 0.8;

    /** Always checked by the user, whatever the model says: a single wrong digit matters. */
    private const ALWAYS_VERIFY = ['imei1', 'imei2', 'serialNumbers', 'barcode'];

    public function __construct(private ProductImageAnalyzer $analyzer) {}

    /** @param list<UploadedFile> $files */
    public function analyze(array $files): array
    {
        if (! $this->analyzer->isConfigured()) {
            throw $this->unavailable('AI stock entry is not set up on this server');
        }

        $shopId = ShopContext::requireShopId();
        $userId = (int) ShopContext::user()->id;
        $this->throttle($shopId, $userId);

        // Read from PHP's request-temporary upload files; nothing is copied or stored.
        $images = array_map(fn (UploadedFile $f) => ['mime' => (string) $f->getMimeType(), 'data' => $f->getContent()], $files);
        $record = $this->reserve($shopId, $userId, count($images), array_sum(array_map(fn ($i) => strlen($i['data']), $images)));

        try {
            $result = $this->analyzer->analyze($images);
            $draft = $this->draft($result['fields']);
        } catch (AnalyzerException $e) {
            $record->update(['status' => 'FAILED']);
            Log::warning('AI stock analysis failed', ['shopId' => $shopId, 'reason' => $e->getMessage()]);
            throw $this->unavailable('AI analysis is unavailable right now. Try again, or enter the details manually.');
        } catch (\Throwable $e) {
            $record->update(['status' => 'FAILED']);
            throw $e;
        }

        $record->update([
            'status' => 'SUCCEEDED',
            'input_tokens' => $result['inputTokens'],
            'output_tokens' => $result['outputTokens'],
        ]);

        return ['analysisId' => $record->id] + $draft;
    }

    private function throttle(int $shopId, int $userId): void
    {
        $key = "ai-stock:$shopId:$userId";
        if (RateLimiter::tooManyAttempts($key, (int) config('services.gemini.rate_per_minute'))) {
            throw new ApiException('Too many AI requests. Wait a minute and try again.', 'AI_4290', 429);
        }
        RateLimiter::hit($key, 60);
    }

    /** Counts and records under a shop row lock so parallel requests cannot pass the daily limit. */
    private function reserve(int $shopId, int $userId, int $imageCount, int $bytes): AiStockAnalysis
    {
        return DB::transaction(function () use ($shopId, $userId, $imageCount, $bytes) {
            Shop::query()->whereKey($shopId)->lockForUpdate()->first();

            $used = AiStockAnalysis::query()->where('created_at', '>=', now()->startOfDay())->count();
            if ($used >= (int) config('services.gemini.daily_shop_limit')) {
                throw new ApiException('Daily AI limit reached for this shop. Enter the details manually.', 'AI_4291', 429);
            }

            return AiStockAnalysis::query()->create([
                'id' => (string) Str::uuid(),
                'user_id' => $userId,
                'model_name' => $this->analyzer->modelName(),
                'status' => 'PENDING',
                'image_count' => $imageCount,
                'input_bytes' => $bytes,
                'expires_at' => now()->addMinutes((int) config('services.gemini.analysis_ttl_minutes')),
            ]);
        });
    }

    /** The model's output is untrusted: keep only known fields, with checked types and lengths. */
    private function draft(array $raw): array
    {
        if (! is_array($raw['product'] ?? null)) {
            throw new AnalyzerException('bad_response');
        }

        $product = [];
        foreach (ProductFields::TEXT as $field => $max) {
            $product[$field] = $this->text($raw['product'][$field] ?? null, $max);
        }
        $serials = is_array($raw['product']['serialNumbers'] ?? null) ? $raw['product']['serialNumbers'] : [];
        $product['serialNumbers'] = array_slice(array_values(array_filter(array_map(
            fn ($s) => $this->text($s, ProductFields::MAX_SERIAL_LENGTH),
            $serials
        ), fn ($s) => $s !== null)), 0, ProductFields::MAX_SERIALS);

        $confidence = [];
        $verify = [];
        foreach ($product as $field => $value) {
            if ($value === null || $value === []) {
                $verify[] = $field;

                continue;
            }
            $score = $raw['confidence'][$field] ?? null;
            if (is_int($score) || is_float($score)) {
                $confidence[$field] = max(0.0, min(1.0, (float) $score));
            }
            if (in_array($field, self::ALWAYS_VERIFY, true) || ($confidence[$field] ?? 0.0) < self::CONFIDENT) {
                $verify[] = $field;
            }
        }

        $warnings = is_array($raw['warnings'] ?? null) ? $raw['warnings'] : [];

        return [
            'product' => $product,
            'confidence' => (object) $confidence,
            'fieldsRequiringVerification' => $verify,
            'warnings' => array_slice(array_values(array_filter(array_map(fn ($w) => $this->text($w, 200), $warnings))), 0, 10),
        ];
    }

    private function text(mixed $value, int $max): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = trim($value);

        // Over-long values are dropped, not cut: a truncated identifier looks valid but is wrong.
        return $value === '' || mb_strlen($value) > $max ? null : $value;
    }

    private function unavailable(string $message): ApiException
    {
        return new ApiException($message, 'AI_5031', 503);
    }
}
