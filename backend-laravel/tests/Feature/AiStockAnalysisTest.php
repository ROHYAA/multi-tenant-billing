<?php

namespace Tests\Feature;

use App\Models\AiStockAnalysis;
use App\Models\Product;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\CreatesApprovedShop;
use Tests\TestCase;

class AiStockAnalysisTest extends TestCase
{
    use CreatesApprovedShop;
    use RefreshDatabase;

    /** 1x1 PNG, so the tests do not need the GD extension. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        config(['services.gemini.key' => 'test-key-secret']);
        Http::preventStrayRequests();

        $this->token = $this->approvedOwnerToken();
    }

    private function image(string $name = 'box.png'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, base64_decode(self::PNG));
    }

    private function analyze(?array $images = null)
    {
        return $this->withHeader('Authorization', 'Bearer '.$this->token)
            ->post('/api/v1/ai-stock/analyze', ['images' => $images ?? [$this->image()]], ['Accept' => 'application/json']);
    }

    private function fakeGemini(string $text, int $status = 200): void
    {
        Http::fake(['generativelanguage.googleapis.com/*' => Http::response([
            'candidates' => [['content' => ['parts' => [['text' => $text]]]]],
            'usageMetadata' => ['promptTokenCount' => 300, 'candidatesTokenCount' => 80],
        ], $status)]);
    }

    public function test_returns_a_cleaned_draft_and_writes_only_usage(): void
    {
        $this->fakeGemini(json_encode([
            'product' => ['brand' => ' Acme ', 'model' => 'X1', 'ram' => 8, 'imei1' => str_repeat('1', 40), 'serialNumbers' => ['SN1', ''], 'price' => 999],
            'confidence' => ['brand' => 0.99, 'model' => 0.4, 'serialNumbers' => 1],
            'warnings' => ['Glare on label'],
        ]));

        $data = $this->analyze()->assertOk()->json('data');

        $this->assertSame('Acme', $data['product']['brand']);
        $this->assertNull($data['product']['ram']);
        $this->assertNull($data['product']['imei1']);
        $this->assertSame(['SN1'], $data['product']['serialNumbers']);
        $this->assertArrayNotHasKey('price', $data['product']);
        $this->assertNotContains('brand', $data['fieldsRequiringVerification']);
        $this->assertContains('model', $data['fieldsRequiringVerification']);
        $this->assertContains('serialNumbers', $data['fieldsRequiringVerification']);
        $this->assertSame(['Glare on label'], $data['warnings']);
        $this->assertSame(0, Product::withoutGlobalScopes()->count());
        $this->assertDatabaseHas('ai_stock_analyses', ['id' => $data['analysisId'], 'status' => 'SUCCEEDED', 'input_tokens' => 300]);
        Http::assertSent(fn ($r) => $r->hasHeader('x-goog-api-key', 'test-key-secret')
            && ! str_contains($r->url(), 'test-key-secret')
            && $r['contents'][0]['parts'][1]['inline_data']['mime_type'] === 'image/png');
    }

    public function test_provider_failures_are_sanitized(): void
    {
        foreach ([['{"error":"bad key test-key-secret"}', 403], ['not json', 200], ['{"nope":1}', 200]] as [$text, $status]) {
            Http::swap(new Factory);
            $this->fakeGemini($text, $status);
            $response = $this->analyze()->assertStatus(503)->assertJsonPath('errorCode', 'AI_5031');
            $this->assertStringNotContainsString('test-key-secret', $response->getContent());
        }
        $this->assertSame(3, AiStockAnalysis::withoutGlobalScopes()->where('status', 'FAILED')->count());
    }

    public function test_rejects_bad_uploads_without_calling_the_provider(): void
    {
        // Fake files take their MIME type from the name, so use a real file to prove the content is checked.
        $path = tempnam(sys_get_temp_dir(), 'ai');
        file_put_contents($path, 'plain text');
        $this->analyze([new UploadedFile($path, 'a.png', 'image/png', null, true)])->assertStatus(400);
        $this->analyze([UploadedFile::fake()->create('big.png', 4000, 'image/png')])->assertStatus(400);
        $this->analyze(array_fill(0, 5, $this->image()))->assertStatus(400);
        $this->analyze([])->assertStatus(400);
        Http::assertNothingSent();
    }

    public function test_daily_and_minute_limits(): void
    {
        $this->fakeGemini('{"product":{}}');
        config(['services.gemini.daily_shop_limit' => 1]);
        $this->analyze()->assertOk();
        $this->analyze()->assertStatus(429)->assertJsonPath('errorCode', 'AI_4291');

        config(['services.gemini.rate_per_minute' => 2]);
        $this->analyze()->assertStatus(429)->assertJsonPath('errorCode', 'AI_4290');
        Http::assertSentCount(1);
    }

    public function test_requires_a_key_and_a_login(): void
    {
        $this->postJson('/api/v1/ai-stock/analyze')->assertStatus(401);

        config(['services.gemini.key' => '']);
        $this->analyze()->assertStatus(503);
        Http::assertNothingSent();
        $this->assertSame(0, AiStockAnalysis::withoutGlobalScopes()->count());
    }
}
