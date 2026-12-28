<?php

namespace App\Services\Ai;

use RuntimeException;

/** Provider failure. The message is a short internal code and is never sent to the client. */
class AnalyzerException extends RuntimeException {}
