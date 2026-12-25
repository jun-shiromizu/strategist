module first_discovery_test {
  import first_discovery.* from "./first-discovery"

  action assertState(condition: bool): bool = all {
    assert(condition),
    now' = now,
    actualEnemyIds' = actualEnemyIds,
    knownEnemyIds' = knownEnemyIds,
    directSightHistory' = directSightHistory,
    directSightBeforeFirstArrival' = directSightBeforeFirstArrival,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    importantEvents' = importantEvents
  }

  run scenarioGTest = {
    init
      .then(queueReport("enemy-a", 1, 0, 1))
      .then(arriveReports(1))
      .then(queueReport("enemy-a", 2, 1, 2))
      .then(queueReport("enemy-b", 3, 2, 2))
      .then(arriveReports(2))
      .then(assertState(
        importantEvents == Set(
          { enemyId: "enemy-a", observedAt: 0 },
          { enemyId: "enemy-b", observedAt: 2 }
        )
        and knownEnemyIds == Set("enemy-a", "enemy-b")
      ))
  }

  run scenarioHTest = {
    init
      .then(queueReport("enemy-a", 1, 0, 2))
      .then(queueReport("enemy-a", 2, 1, 1))
      .then(assertState(
        knownEnemyIds.size() == 0
        and importantEvents.size() == 0
      ))
      .then(arriveReports(1))
      .then(assertState(
        knownEnemyIds == Set("enemy-a")
        and importantEvents == Set({ enemyId: "enemy-a", observedAt: 1 })
        and pendingReports.size() == 1
      ))
  }

  run scenarioDirectSightTest = {
    init
      .then(observeEnemyDirectly("enemy-a"))
      .then(queueReport("enemy-a", 1, 0, 1))
      .then(arriveReports(1))
      .then(assertState(
        importantEvents.size() == 0
        and knownEnemyIds.contains("enemy-a")
        and I8_firstDiscoveryUsesArrivedInformation
      ))
  }

  run scenarioITest = {
    init
      .then(queueReport("enemy-a", 1, 2, 3))
      .then(queueReport("enemy-a", 2, 1, 3))
      .then(queueReport("enemy-a", 3, 1, 3))
      .then(arriveReports(3))
      .then(assertState(
        importantEvents == Set({ enemyId: "enemy-a", observedAt: 1 })
        and arrivedReports.size() == 3
        and I8_firstDiscoveryUsesArrivedInformation
      ))
  }

  run scenarioNoSkippingPendingReportsTest = {
    init
      .then(queueReport("enemy-a", 1, 0, 1))
      .then(queueReport("enemy-b", 2, 1, 2))
      .then(assertState(not(validArrivalTime(2))))
      .then(arriveReports(1))
      .then(assertState(
        knownEnemyIds == Set("enemy-a")
        and pendingReports.size() == 1
        and I8_firstDiscoveryUsesArrivedInformation
      ))
  }
}
