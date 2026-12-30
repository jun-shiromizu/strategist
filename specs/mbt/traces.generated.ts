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
  ],
  "discoveryTraces": [
    {
      "id": "scenario-G-known-scout-report",
      "source": "specs/quint/first-discovery-test.qnt:scenarioGTest",
      "actions": [
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 1,
            "enemyId": "enemy-a",
            "observedAt": 0,
            "arrivedAt": 1
          }
        },
        {
          "kind": "arriveDiscoveries",
          "time": 1,
          "expected": [
            {
              "enemyId": "enemy-a",
              "observedAt": 0
            }
          ]
        },
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 2,
            "enemyId": "enemy-a",
            "observedAt": 1,
            "arrivedAt": 2
          }
        },
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 3,
            "enemyId": "enemy-b",
            "observedAt": 2,
            "arrivedAt": 2
          }
        },
        {
          "kind": "arriveDiscoveries",
          "time": 2,
          "expected": [
            {
              "enemyId": "enemy-a",
              "observedAt": 0
            },
            {
              "enemyId": "enemy-b",
              "observedAt": 2
            }
          ]
        }
      ]
    },
    {
      "id": "scenario-H-pending-observation",
      "source": "specs/quint/first-discovery-test.qnt:scenarioHTest",
      "actions": [
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 1,
            "enemyId": "enemy-a",
            "observedAt": 0,
            "arrivedAt": 2
          }
        },
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 2,
            "enemyId": "enemy-a",
            "observedAt": 1,
            "arrivedAt": 1
          }
        },
        {
          "kind": "arriveDiscoveries",
          "time": 1,
          "expected": [
            {
              "enemyId": "enemy-a",
              "observedAt": 1
            }
          ]
        }
      ]
    },
    {
      "id": "scenario-I-simultaneous-arrival",
      "source": "specs/quint/first-discovery-test.qnt:scenarioITest",
      "actions": [
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 1,
            "enemyId": "enemy-a",
            "observedAt": 2,
            "arrivedAt": 3
          }
        },
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 2,
            "enemyId": "enemy-a",
            "observedAt": 1,
            "arrivedAt": 3
          }
        },
        {
          "kind": "queueDiscovery",
          "report": {
            "reportId": 3,
            "enemyId": "enemy-a",
            "observedAt": 1,
            "arrivedAt": 3
          }
        },
        {
          "kind": "arriveDiscoveries",
          "time": 3,
          "expected": [
            {
              "enemyId": "enemy-a",
              "observedAt": 1
            }
          ]
        }
      ]
    }
  ],
  "formationTraces": [
    {
      "id": "scenario-formation-hidden-before-battle",
      "source": "specs/quint/formation-test.qnt:noFormationVisibleBeforeBattleTest",
      "actions": [
        {
          "kind": "init",
          "pattern": 0
        }
      ]
    },
    {
      "id": "scenario-formation-dispersed",
      "source": "specs/quint/formation-test.qnt:noFormationVisibleForDispersedTest",
      "actions": [
        {
          "kind": "init",
          "pattern": 2
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        }
      ]
    },
    {
      "id": "scenario-formation-pending-report",
      "source": "specs/quint/formation-test.qnt:pendingReportRevealsNothingTest",
      "actions": [
        {
          "kind": "init",
          "pattern": 1
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "dispatchReport",
          "corps": 2
        }
      ]
    },
    {
      "id": "scenario-formation-delivered-report",
      "source": "specs/quint/formation-test.qnt:deliveredReportRevealsOnlyThatCorpsTest",
      "actions": [
        {
          "kind": "init",
          "pattern": 0
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "deliverReport",
          "corps": 0
        }
      ]
    },
    {
      "id": "scenario-formation-same-rows",
      "source": "specs/quint/formation-test.qnt:sameRowsForDifferentCorpsCountTest",
      "actions": [
        {
          "kind": "init",
          "pattern": 2
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "deliverReport",
          "corps": 0
        },
        {
          "kind": "init",
          "pattern": 1
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "deliverReport",
          "corps": 0
        }
      ]
    },
    {
      "id": "formation-random-seed-61",
      "source": "specs/quint/formation.qnt:step (seed 61)",
      "actions": [
        {
          "kind": "init",
          "pattern": 3
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 4
        },
        {
          "kind": "dispatchReport",
          "corps": 2
        },
        {
          "kind": "deliverReport",
          "corps": 4
        },
        {
          "kind": "dispatchReport",
          "corps": 3
        },
        {
          "kind": "deliverReport",
          "corps": 2
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "dispatchReport",
          "corps": 1
        },
        {
          "kind": "deliverReport",
          "corps": 3
        }
      ]
    },
    {
      "id": "formation-random-seed-62",
      "source": "specs/quint/formation.qnt:step (seed 62)",
      "actions": [
        {
          "kind": "init",
          "pattern": 1
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "dispatchReport",
          "corps": 2
        },
        {
          "kind": "deliverReport",
          "corps": 0
        },
        {
          "kind": "dispatchReport",
          "corps": 1
        },
        {
          "kind": "deliverReport",
          "corps": 1
        },
        {
          "kind": "deliverReport",
          "corps": 2
        }
      ]
    },
    {
      "id": "formation-random-seed-63",
      "source": "specs/quint/formation.qnt:step (seed 63)",
      "actions": [
        {
          "kind": "init",
          "pattern": 0
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "advancePhase"
        },
        {
          "kind": "dispatchReport",
          "corps": 0
        },
        {
          "kind": "dispatchReport",
          "corps": 1
        },
        {
          "kind": "deliverReport",
          "corps": 1
        },
        {
          "kind": "deliverReport",
          "corps": 0
        }
      ]
    }
  ]
} as const;
