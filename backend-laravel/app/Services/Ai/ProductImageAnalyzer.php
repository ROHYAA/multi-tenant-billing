<?php

namespace App\Services\Ai;

interface ProductImageAnalyzer
{
    /**
     * @param  list<array{mime: string, data: string}>  $images  raw image bytes
     * @return array{fields: array<string, mixed>, inputTokens: ?int, outputTokens: ?int}
     *
     * @throws AnalyzerException
     */
    public function analyze(array $images): array;

    public function isConfigured(): bool;

    public function modelName(): string;
}
