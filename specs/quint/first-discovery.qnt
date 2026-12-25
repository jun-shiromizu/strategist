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
  var directSightHistory: Set[str]
  var directSightBeforeFirstArrival: Set[str]
  var pendingReports: Set[DiscoveryReport]
  var arrivedReports: Set[DiscoveryReport]
  var importantEvents: Set[FirstDiscoveryEvent]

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

  pure def expectedFirstDiscoveryEvents(
    reports: Set[DiscoveryReport],
    directlyKnownBeforeArrival: Set[str]
  ): Set[FirstDiscoveryEvent] = {
    val firstArrivalBatch = reports.filter(report =>
      reports.forall(other =>
        other.enemyId != report.enemyId
        or report.arrivedAt <= other.arrivedAt
      )
    )
    firstArrivalBatch.filter(report =>
      not(directlyKnownBeforeArrival.contains(report.enemyId))
      and firstArrivalBatch.forall(other =>
        other.enemyId != report.enemyId
        or report.observedAt <= other.observedAt
      )
    ).map(report => {
      enemyId: report.enemyId,
      observedAt: report.observedAt
    })
  }

  def validArrivalTime(arrivalTime: int): bool =
    arrivalTime >= now
    and pendingReports.exists(report => report.arrivedAt == arrivalTime)
    and pendingReports.forall(report => arrivalTime <= report.arrivedAt)

  action init: bool = all {
    now' = 0,
    actualEnemyIds' = Set("enemy-a", "enemy-b"),
    knownEnemyIds' = Set(),
    directSightHistory' = Set(),
    directSightBeforeFirstArrival' = Set(),
    pendingReports' = Set(),
    arrivedReports' = Set(),
    importantEvents' = Set()
  }

  action queueReport(
    enemyId: str,
    reportId: int,
    observedAt: int,
    arrivedAt: int
  ): bool = all {
    enemyId.in(Set("enemy-a", "enemy-b")),
    0 <= observedAt,
    observedAt <= arrivedAt,
    now < arrivedAt,
    not(pendingReports.exists(report => report.reportId == reportId)),
    not(arrivedReports.exists(report => report.reportId == reportId)),
    now' = now,
    actualEnemyIds' = actualEnemyIds,
    knownEnemyIds' = knownEnemyIds,
    directSightHistory' = directSightHistory,
    directSightBeforeFirstArrival' = directSightBeforeFirstArrival,
    pendingReports' = pendingReports.union(Set({
      enemyId: enemyId,
      reportId: reportId,
      observedAt: observedAt,
      arrivedAt: arrivedAt
    })),
    arrivedReports' = arrivedReports,
    importantEvents' = importantEvents
  }

  action arriveReports(arrivalTime: int): bool = {
    val batch = pendingReports.filter(report => report.arrivedAt == arrivalTime)
    val knownFromSources = arrivedReports.map(report => report.enemyId).union(directSightHistory)
    val newEvents = firstDiscoveryEvents(batch, knownFromSources)
    val firstArrivalEnemyIds = batch.map(report => report.enemyId).filter(enemyId =>
      not(arrivedReports.exists(report => report.enemyId == enemyId))
    )
    all {
      validArrivalTime(arrivalTime),
      now' = arrivalTime,
      actualEnemyIds' = actualEnemyIds,
      knownEnemyIds' = knownEnemyIds.union(batch.map(report => report.enemyId)),
      directSightHistory' = directSightHistory,
      directSightBeforeFirstArrival' = directSightBeforeFirstArrival.union(
        firstArrivalEnemyIds.filter(enemyId => directSightHistory.contains(enemyId))
      ),
      pendingReports' = pendingReports.filter(report => not(batch.contains(report))),
      arrivedReports' = arrivedReports.union(batch),
      importantEvents' = importantEvents.union(newEvents)
    }
  }

  action observeEnemyDirectly(enemyId: str): bool = all {
    enemyId.in(Set("enemy-a", "enemy-b")),
    now' = now,
    actualEnemyIds' = actualEnemyIds,
    knownEnemyIds' = knownEnemyIds.union(Set(enemyId)),
    directSightHistory' = directSightHistory.union(Set(enemyId)),
    directSightBeforeFirstArrival' = directSightBeforeFirstArrival,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    importantEvents' = importantEvents
  }

  val I8_firstDiscoveryUsesArrivedInformation =
    knownEnemyIds == arrivedReports.map(report => report.enemyId).union(directSightHistory)
    and
    importantEvents == expectedFirstDiscoveryEvents(arrivedReports, directSightBeforeFirstArrival)
    and importantEvents.forall(event =>
      arrivedReports.exists(report =>
        report.enemyId == event.enemyId
        and report.observedAt == event.observedAt
      )
    )

  action step: bool = any {
    queueReport("enemy-a", 1, 0, 1),
    queueReport("enemy-a", 2, 1, 1),
    queueReport("enemy-a", 4, 0, 1),
    queueReport("enemy-b", 3, 2, 2),
    arriveReports(1),
    arriveReports(2),
    observeEnemyDirectly("enemy-a")
  }

  action buggyActualStateArrival(arrivalTime: int): bool = {
    val batch = pendingReports.filter(report => report.arrivedAt == arrivalTime)
    val knownFromSources = arrivedReports.map(report => report.enemyId).union(directSightHistory)
    val firstArrivalEnemyIds = batch.map(report => report.enemyId).filter(enemyId =>
      not(arrivedReports.exists(report => report.enemyId == enemyId))
    )
    all {
      validArrivalTime(arrivalTime),
      now' = arrivalTime,
      actualEnemyIds' = actualEnemyIds,
      knownEnemyIds' = knownEnemyIds.union(batch.map(report => report.enemyId)).union(actualEnemyIds),
      directSightHistory' = directSightHistory,
      directSightBeforeFirstArrival' = directSightBeforeFirstArrival.union(
        firstArrivalEnemyIds.filter(enemyId => directSightHistory.contains(enemyId))
      ),
      pendingReports' = pendingReports.filter(report => not(batch.contains(report))),
      arrivedReports' = arrivedReports.union(batch),
      importantEvents' = importantEvents.union(
        firstDiscoveryEvents(batch, knownFromSources.union(actualEnemyIds))
      )
    }
  }

  action buggyLatestObservationArrival(arrivalTime: int): bool = {
    val batch = pendingReports.filter(report => report.arrivedAt == arrivalTime)
    val knownFromSources = arrivedReports.map(report => report.enemyId).union(directSightHistory)
    val firstArrivalEnemyIds = batch.map(report => report.enemyId).filter(enemyId =>
      not(arrivedReports.exists(report => report.enemyId == enemyId))
    )
    val latestEvents = batch.filter(report =>
      not(knownFromSources.contains(report.enemyId))
      and batch.forall(other =>
        other.enemyId != report.enemyId
        or report.observedAt >= other.observedAt
      )
    ).map(report => {
      enemyId: report.enemyId,
      observedAt: report.observedAt
    })
    all {
      validArrivalTime(arrivalTime),
      now' = arrivalTime,
      actualEnemyIds' = actualEnemyIds,
      knownEnemyIds' = knownEnemyIds.union(batch.map(report => report.enemyId)),
      directSightHistory' = directSightHistory,
      directSightBeforeFirstArrival' = directSightBeforeFirstArrival.union(
        firstArrivalEnemyIds.filter(enemyId => directSightHistory.contains(enemyId))
      ),
      pendingReports' = pendingReports.filter(report => not(batch.contains(report))),
      arrivedReports' = arrivedReports.union(batch),
      importantEvents' = importantEvents.union(latestEvents)
    }
  }

  action stepWithActualStateLeak: bool = any {
    step,
    buggyActualStateArrival(1),
    buggyActualStateArrival(2)
  }

  action stepWithLatestObservationBug: bool = any {
    step,
    buggyLatestObservationArrival(1),
    buggyLatestObservationArrival(2)
  }
}
