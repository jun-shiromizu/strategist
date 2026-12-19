export const traceData = {
  "config": {
    "initialSeed": 51051,
    "battleId": "river-three",
    "mode": "hard",
    "zones": {
      "base": {
        "x": 1,
        "y": 6
      },
      "middle": {
        "x": 10,
        "y": 6
      },
      "enemy": {
        "x": 16,
        "y": 6
      }
    }
  },
  "traces": [
    {
      "id": "scenario-A-unreported-enemy",
      "source": "specs/quint/info-separation-test.qnt:scenarioATest",
      "actions": [
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "enemy"
        },
        {
          "kind": "waitScout",
          "id": "one",
          "phase": "unreported"
        }
      ]
    },
    {
      "id": "scenario-B-order-delay",
      "source": "specs/quint/info-separation-test.qnt:scenarioBTest",
      "actions": [
        {
          "kind": "issueOrder",
          "zone": "enemy"
        },
        {
          "kind": "waitOrder",
          "phase": "delivered"
        },
        {
          "kind": "waitOrder",
          "phase": "returned"
        }
      ]
    },
    {
      "id": "scenario-C-reversed-reports",
      "source": "specs/quint/info-separation-test.qnt:scenarioCTest",
      "actions": [
        {
          "kind": "issueOrder",
          "zone": "enemy"
        },
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "enemy"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "dispatchScout",
          "id": "two",
          "zone": "middle"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "waitScout",
          "id": "two",
          "phase": "report"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "waitScout",
          "id": "one",
          "phase": "report"
        }
      ]
    },
    {
      "id": "scenario-D-scout-limit",
      "source": "specs/quint/info-separation-test.qnt:scenarioDLimitTest",
      "actions": [
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "middle"
        },
        {
          "kind": "dispatchScout",
          "id": "two",
          "zone": "enemy"
        },
        {
          "kind": "dispatchScout",
          "id": "three",
          "zone": "base",
          "rejected": "scout-limit"
        }
      ]
    },
    {
      "id": "scenario-E-scout-turnback-unreported",
      "source": "specs/quint/info-separation-test.qnt:scenarioETest",
      "actions": [
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "enemy"
        },
        {
          "kind": "waitScout",
          "id": "one",
          "phase": "unreported"
        },
        {
          "kind": "waitScout",
          "id": "one",
          "phase": "report"
        }
      ]
    },
    {
      "id": "scenario-F-order-reached-unreported",
      "source": "specs/quint/info-separation-test.qnt:scenarioFTest",
      "actions": [
        {
          "kind": "issueOrder",
          "zone": "enemy"
        },
        {
          "kind": "waitOrder",
          "phase": "delivered"
        },
        {
          "kind": "waitOrder",
          "phase": "returned"
        },
        {
          "kind": "waitOrder",
          "phase": "returned"
        }
      ]
    },
    {
      "id": "random-seed-51",
      "source": "specs/quint/info-separation.qnt:step (seed 51)",
      "actions": [
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "issueOrder",
          "zone": "middle"
        },
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "base"
        }
      ]
    },
    {
      "id": "random-seed-52",
      "source": "specs/quint/info-separation.qnt:step (seed 52)",
      "actions": [
        {
          "kind": "environment"
        },
        {
          "kind": "issueOrder",
          "zone": "base"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "tick"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "dispatchScout",
          "id": "one",
          "zone": "base"
        }
      ]
    },
    {
      "id": "random-seed-53",
      "source": "specs/quint/info-separation.qnt:step (seed 53)",
      "actions": [
        {
          "kind": "issueOrder",
          "zone": "middle"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "dispatchScout",
          "id": "two",
          "zone": "base"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "waitScout",
          "id": "two",
          "phase": "report"
        },
        {
          "kind": "environment"
        },
        {
          "kind": "environment"
        }
      ]
    }
  ]
} as const;
