module first_discovery {
  type DiscoveryReport = {
    enemyId: str,
    reportId: int,
    observedAt: int,
    arrivedAt: int
  }

  type FirstDiscoveryEvent = {
    enemyId: str,
    observedAt: int
  }

  var now: int
  var actualEnemyIds: Set[str]
  var knownEnemyIds: Set[str]
  var pendingReports: Set[DiscoveryReport]
  var arrivedReports: Set[DiscoveryReport]
  var importantEvents: Set[FirstDiscoveryEvent]
  var expectedEvents: Set[FirstDiscoveryEvent]

  pure def earliestReports(
    batch: Set[DiscoveryReport],
    alreadyKnown: Set[str]
  ): Set[DiscoveryReport] =
    batch.filter(report =>
      not(alreadyKnown.contains(report.enemyId))
      and batch.forall(other =>
        other.enemyId != report.enemyId
        or report.observedAt <= other.observedAt
      )
    )

  pure def firstDiscoveryEvents(
    batch: Set[DiscoveryReport],
    alreadyKnown: Set[str]
  ): Set[FirstDiscoveryEvent] =
    earliestReports(batch, alreadyKnown).map(report => {
      enemyId: report.enemyId,
      observedAt: report.observedAt
    })

  action init: bool = all {
    now' = 0,
    actualEnemyIds' = Set("enemy-a", "enemy-b"),
    knownEnemyIds' = Set(),
    pendingReports' = Set(),
    arrivedReports' = Set(),
    importantEvents' = Set(),
    expectedEvents' = Set()
  }

  action queueReport(
    enemyId: str,
    reportId: int,
    observedAt: int,
    arrivedAt: int
  ): bool = all {
    enemyId.in(Set("enemy-a", "enemy-b")),
    0 <= observedAt,
    now < arrivedAt,
    not(pendingReports.exists(report => report.reportId == reportId)),
    not(arrivedReports.exists(report => report.reportId == reportId)),
    now' = now,
    actualEnemyIds' = actualEnemyIds,
    knownEnemyIds' = knownEnemyIds,
    pendingReports' = pendingReports.union(Set({
      enemyId: enemyId,
      reportId: reportId,
      observedAt: observedAt,
      arrivedAt: arrivedAt
    })),
    arrivedReports' = arrivedReports,
    importantEvents' = importantEvents,
    expectedEvents' = expectedEvents
  }

  action arriveReports(arrivalTime: int): bool = {
    val batch = pendingReports.filter(report => report.arrivedAt == arrivalTime)
    val newEvents = firstDiscoveryEvents(batch, knownEnemyIds)
    all {
      batch.size() > 0,
      arrivalTime >= now,
      now' = arrivalTime,
      actualEnemyIds' = actualEnemyIds,
      knownEnemyIds' = knownEnemyIds.union(batch.map(report => report.enemyId)),
      pendingReports' = pendingReports.filter(report => not(batch.contains(report))),
      arrivedReports' = arrivedReports.union(batch),
      importantEvents' = importantEvents.union(newEvents),
      expectedEvents' = expectedEvents.union(newEvents)
    }
  }

  action observeEnemyDirectly(enemyId: str): bool = all {
    enemyId.in(Set("enemy-a", "enemy-b")),
    now' = now,
    actualEnemyIds' = actualEnemyIds,
    knownEnemyIds' = knownEnemyIds.union(Set(enemyId)),
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    importantEvents' = importantEvents,
    expectedEvents' = expectedEvents
  }

  val I8_firstDiscoveryUsesArrivedInformation =
    importantEvents == expectedEvents
    and importantEvents.forall(event =>
      arrivedReports.exists(report =>
        report.enemyId == event.enemyId
        and report.observedAt == event.observedAt
      )
    )

  action step: bool = any {
    queueReport("enemy-a", 1, 0, 1),
    queueReport("enemy-a", 2, 1, 2),
    queueReport("enemy-b", 3, 2, 2),
    arriveReports(1),
    arriveReports(2),
    observeEnemyDirectly("enemy-a")
  }

  action buggyActualStateArrival(arrivalTime: int): bool = {
    val batch = pendingReports.filter(report => report.arrivedAt == arrivalTime)
    all {
      batch.size() > 0,
      arrivalTime >= now,
      now' = arrivalTime,
      actualEnemyIds' = actualEnemyIds,
      knownEnemyIds' = knownEnemyIds.union(batch.map(report => report.enemyId)),
      pendingReports' = pendingReports.filter(report => not(batch.contains(report))),
      arrivedReports' = arrivedReports.union(batch),
      importantEvents' = importantEvents.union(
        firstDiscoveryEvents(batch, knownEnemyIds.union(actualEnemyIds))
      ),
      expectedEvents' = expectedEvents.union(
        firstDiscoveryEvents(batch, knownEnemyIds)
      )
    }
  }

  action stepWithActualStateLeak: bool = any {
    step,
    buggyActualStateArrival(1),
    buggyActualStateArrival(2)
  }
}
