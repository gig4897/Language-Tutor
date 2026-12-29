/**
 * A model board for tests, screenshots and the e2e spec (which serves it in place of the
 * published file): every state the page has to draw.
 *
 *   · Gemma 4 31B and Claude Sonnet 5.6 — recommended in all seven (`recommendedAll`: a row box)
 *   · Mistral Small 3.2 — recommended in three (solid boxes), provisional in Hindi (dashed),
 *     fit for beginners only in Arabic, usable in Mandarin, not recommended in Bengali
 *   · Gemma 3 12B — provisional, usable, beginners only, not recommended, a stale Hindi result,
 *     and no Bengali result at all
 *   · Qwen 3.5 9B, Llama 3.1 8B — nothing recommended; stale and missing results
 *   · Gemini 3.5 Flash-Lite — a cloud model with conversations sat but not yet read (provisional)
 *
 * Test material only: nothing in the app imports this. The names are real model lines; the
 * numbers are invented.
 */
import type { ModelBoard } from '@/contracts';

export const SAMPLE_BOARD: ModelBoard = {
  "examVersion": "2026.12-b",
  "generatedAt": "2026-12-28T16:40:00.000Z",
  "thresholds": {
    "fit": 90,
    "usable": 85
  },
  "rules": [
    "A model is fit for a language when it scores 90 or more out of 100 on the exam; usable from 85.",
    "We recommend a model for a language only when it is fit on beginner and intermediate material and in the conversation test, at every level from A1 to B2, and a person has read its conversations.",
    "A result from an earlier paper, or from a run that did not finish, is shown but never recommended.",
    "Every result is shown. Any model can still be connected."
  ],
  "models": [
    {
      "id": "google/gemma-4-31b-it",
      "name": "Gemma 4 31B",
      "family": "Gemma",
      "open": true,
      "paramsB": 31,
      "hardware": "24 GB GPU or 32 GB Mac",
      "results": {
        "zh": {
          "score": 93,
          "verdict": "good",
          "basic": 95,
          "intermediate": 91,
          "conversation": {
            "score": 92,
            "byLevel": {
              "A1": 96,
              "A2": 94,
              "B1": 91,
              "B2": 88
            },
            "read": true
          },
          "recommended": true
        },
        "hi": {
          "score": 92,
          "verdict": "good",
          "basic": 94,
          "intermediate": 90,
          "conversation": {
            "score": 91,
            "byLevel": {
              "A1": 95,
              "A2": 93,
              "B1": 90,
              "B2": 87
            },
            "read": true
          },
          "recommended": true
        },
        "es": {
          "score": 96,
          "verdict": "good",
          "basic": 97,
          "intermediate": 95,
          "conversation": {
            "score": 95,
            "byLevel": {
              "A1": 99,
              "A2": 97,
              "B1": 94,
              "B2": 91
            },
            "read": true
          },
          "recommended": true
        },
        "ar": {
          "score": 92,
          "verdict": "good",
          "basic": 94,
          "intermediate": 90,
          "conversation": {
            "score": 90,
            "byLevel": {
              "A1": 94,
              "A2": 92,
              "B1": 89,
              "B2": 86
            },
            "read": true
          },
          "recommended": true
        },
        "fr": {
          "score": 96,
          "verdict": "good",
          "basic": 97,
          "intermediate": 94,
          "conversation": {
            "score": 94,
            "byLevel": {
              "A1": 98,
              "A2": 96,
              "B1": 93,
              "B2": 90
            },
            "read": true
          },
          "recommended": true
        },
        "bn": {
          "score": 91,
          "verdict": "good",
          "basic": 93,
          "intermediate": 90,
          "conversation": {
            "score": 90,
            "byLevel": {
              "A1": 94,
              "A2": 92,
              "B1": 89,
              "B2": 86
            },
            "read": true
          },
          "recommended": true
        },
        "pt": {
          "score": 95,
          "verdict": "good",
          "basic": 96,
          "intermediate": 94,
          "conversation": {
            "score": 93,
            "byLevel": {
              "A1": 97,
              "A2": 95,
              "B1": 92,
              "B2": 89
            },
            "read": true
          },
          "recommended": true
        }
      },
      "recommendedAll": true
    },
    {
      "id": "mistralai/mistral-small-3.2-24b-instruct",
      "name": "Mistral Small 3.2 24B",
      "family": "Mistral",
      "open": true,
      "paramsB": 24,
      "hardware": "16 GB GPU or 24 GB Mac",
      "results": {
        "es": {
          "score": 93,
          "verdict": "good",
          "basic": 95,
          "intermediate": 91,
          "conversation": {
            "score": 92,
            "byLevel": {
              "A1": 96,
              "A2": 94,
              "B1": 91,
              "B2": 88
            },
            "read": true
          },
          "recommended": true
        },
        "fr": {
          "score": 94,
          "verdict": "good",
          "basic": 96,
          "intermediate": 92,
          "conversation": {
            "score": 92,
            "byLevel": {
              "A1": 96,
              "A2": 94,
              "B1": 91,
              "B2": 88
            },
            "read": true
          },
          "recommended": true
        },
        "pt": {
          "score": 93,
          "verdict": "good",
          "basic": 94,
          "intermediate": 91,
          "conversation": {
            "score": 91,
            "byLevel": {
              "A1": 95,
              "A2": 93,
              "B1": 90,
              "B2": 87
            },
            "read": true
          },
          "recommended": true
        },
        "hi": {
          "score": 91,
          "verdict": "good",
          "basic": 93,
          "intermediate": 90,
          "recommended": false,
          "provisional": true,
          "notes": [
            "3 answers were lost to failed or timed-out requests and scored 0."
          ]
        },
        "ar": {
          "score": 90,
          "verdict": "good",
          "basic": 96,
          "intermediate": 84,
          "recommended": false,
          "notes": [
            "Fit for beginners only: 84 on intermediate (B1–B2) material."
          ]
        },
        "zh": {
          "score": 86,
          "verdict": "marginal",
          "basic": 88,
          "intermediate": 84,
          "recommended": false
        },
        "bn": {
          "score": 71,
          "verdict": "poor",
          "basic": 78,
          "intermediate": 63,
          "recommended": false,
          "notes": [
            "Mixed scripts in its Bengali"
          ]
        }
      },
      "recommendedAll": false
    },
    {
      "id": "google/gemma-3-12b-it",
      "name": "Gemma 3 12B",
      "family": "Gemma",
      "open": true,
      "paramsB": 12,
      "hardware": "8 GB GPU or 16 GB Mac",
      "results": {
        "es": {
          "score": 92,
          "verdict": "good",
          "basic": 94,
          "intermediate": 90,
          "recommended": false,
          "provisional": true
        },
        "fr": {
          "score": 91,
          "verdict": "good",
          "basic": 93,
          "intermediate": 90,
          "recommended": false,
          "provisional": true
        },
        "pt": {
          "score": 88,
          "verdict": "marginal",
          "basic": 89,
          "intermediate": 86,
          "recommended": false
        },
        "zh": {
          "score": 90,
          "verdict": "good",
          "basic": 97,
          "intermediate": 83,
          "recommended": false,
          "notes": [
            "Fit for beginners only: 83 on intermediate (B1–B2) material."
          ]
        },
        "ar": {
          "score": 74,
          "verdict": "poor",
          "basic": 80,
          "intermediate": 67,
          "recommended": false
        },
        "hi": {
          "score": 91,
          "verdict": "good",
          "basic": 92,
          "intermediate": 90,
          "recommended": false,
          "stale": true,
          "notes": [
            "From the earlier paper"
          ]
        }
      },
      "recommendedAll": false
    },
    {
      "id": "qwen/qwen3.5-9b",
      "name": "Qwen 3.5 9B",
      "family": "Qwen",
      "open": true,
      "paramsB": 9,
      "hardware": "8 GB GPU or 16 GB Mac",
      "note": "Tested with reasoning switched off.",
      "results": {
        "zh": {
          "score": 87,
          "verdict": "marginal",
          "basic": 90,
          "intermediate": 84,
          "recommended": false
        },
        "es": {
          "score": 86,
          "verdict": "marginal",
          "basic": 88,
          "intermediate": 83,
          "recommended": false
        },
        "pt": {
          "score": 85,
          "verdict": "marginal",
          "basic": 87,
          "intermediate": 82,
          "recommended": false
        },
        "fr": {
          "score": 80,
          "verdict": "poor",
          "basic": 84,
          "intermediate": 75,
          "recommended": false
        },
        "hi": {
          "score": 68,
          "verdict": "poor",
          "basic": 74,
          "intermediate": 61,
          "recommended": false
        },
        "bn": {
          "score": 55,
          "verdict": "poor",
          "basic": 60,
          "intermediate": 49,
          "recommended": false
        },
        "ar": {
          "score": 72,
          "verdict": "poor",
          "basic": 77,
          "intermediate": 66,
          "recommended": false,
          "stale": true,
          "notes": [
            "The run did not finish"
          ]
        }
      },
      "recommendedAll": false
    },
    {
      "id": "meta-llama/llama-3.1-8b-instruct",
      "name": "Llama 3.1 8B",
      "family": "Llama",
      "open": true,
      "paramsB": 8,
      "hardware": "6 GB GPU or 8 GB Mac",
      "results": {
        "es": {
          "score": 79,
          "verdict": "poor",
          "basic": 83,
          "intermediate": 74,
          "recommended": false
        },
        "fr": {
          "score": 77,
          "verdict": "poor",
          "basic": 82,
          "intermediate": 71,
          "recommended": false
        },
        "pt": {
          "score": 78,
          "verdict": "poor",
          "basic": 82,
          "intermediate": 73,
          "recommended": false
        },
        "zh": {
          "score": 61,
          "verdict": "poor",
          "basic": 66,
          "intermediate": 55,
          "recommended": false
        }
      },
      "recommendedAll": false
    },
    {
      "id": "anthropic/claude-sonnet-5.6",
      "name": "Claude Sonnet 5.6",
      "family": "Claude",
      "open": false,
      "results": {
        "zh": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "hi": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "es": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "ar": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "fr": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "bn": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        },
        "pt": {
          "score": 98,
          "verdict": "good",
          "basic": 99,
          "intermediate": 97,
          "conversation": {
            "score": 97,
            "byLevel": {
              "A1": 100,
              "A2": 99,
              "B1": 96,
              "B2": 93
            },
            "read": true
          },
          "recommended": true
        }
      },
      "recommendedAll": true
    },
    {
      "id": "google/gemini-3.5-flash-lite",
      "name": "Gemini 3.5 Flash-Lite",
      "family": "Gemini",
      "open": false,
      "results": {
        "zh": {
          "score": 95,
          "verdict": "good",
          "basic": 96,
          "intermediate": 93,
          "conversation": {
            "score": 93,
            "byLevel": {
              "A1": 97,
              "A2": 95,
              "B1": 92,
              "B2": 89
            },
            "read": true
          },
          "recommended": true
        },
        "es": {
          "score": 96,
          "verdict": "good",
          "basic": 97,
          "intermediate": 95,
          "conversation": {
            "score": 94,
            "byLevel": {
              "A1": 98,
              "A2": 96,
              "B1": 93,
              "B2": 90
            },
            "read": true
          },
          "recommended": true
        },
        "fr": {
          "score": 96,
          "verdict": "good",
          "basic": 97,
          "intermediate": 94,
          "conversation": {
            "score": 94,
            "byLevel": {
              "A1": 98,
              "A2": 96,
              "B1": 93,
              "B2": 90
            },
            "read": true
          },
          "recommended": true
        },
        "pt": {
          "score": 95,
          "verdict": "good",
          "basic": 96,
          "intermediate": 94,
          "conversation": {
            "score": 93,
            "byLevel": {
              "A1": 97,
              "A2": 95,
              "B1": 92,
              "B2": 89
            },
            "read": true
          },
          "recommended": true
        },
        "hi": {
          "score": 93,
          "verdict": "good",
          "basic": 94,
          "intermediate": 91,
          "conversation": {
            "score": 92,
            "byLevel": {
              "A1": 96,
              "A2": 94,
              "B1": 91,
              "B2": 88
            },
            "read": false
          },
          "recommended": false,
          "provisional": true,
          "notes": [
            "Its conversations have not been read yet"
          ]
        },
        "ar": {
          "score": 92,
          "verdict": "good",
          "basic": 94,
          "intermediate": 90,
          "conversation": {
            "score": 91,
            "byLevel": {
              "A1": 95,
              "A2": 93,
              "B1": 90,
              "B2": 87
            },
            "read": false
          },
          "recommended": false,
          "provisional": true,
          "notes": [
            "Its conversations have not been read yet"
          ]
        },
        "bn": {
          "score": 88,
          "verdict": "marginal",
          "basic": 90,
          "intermediate": 86,
          "recommended": false
        }
      },
      "recommendedAll": false
    }
  ]
};

/**
 * The same board as it stands before any model has sat the conversation test (today's real
 * state): no conversation scores, nothing solidly recommended — what was recommended, or
 * provisional, is provisional — and `conversationPending` set.
 */
export function pendingBoard(board: ModelBoard = SAMPLE_BOARD): ModelBoard {
  return {
    ...board,
    conversationPending: true,
    models: board.models.map((model) => ({
      ...model,
      recommendedAll: false,
      results: Object.fromEntries(
        Object.entries(model.results).map(([lang, cell]) => {
          const { conversation: _conversation, ...rest } = cell;
          return [lang, { ...rest, recommended: false, ...(cell.recommended || cell.provisional ? { provisional: true } : {}) }];
        }),
      ),
    })),
  };
}
