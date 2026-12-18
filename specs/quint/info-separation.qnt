module info_separation {
  type Zone = str
  type Ally = str
  type Scout = str
  type Phase = str

  type EnemyInfo = {
    present: bool,
    zone: Zone,
    strength: int,
    observedAt: int
  }

  type AllyInfo = {
    zone: Zone,
    observedAt: int
  }

  type Report = {
    enemy: EnemyInfo,
    allies: Ally -> AllyInfo
  }

  type Courier = {
    phase: Phase,
    previousPhase: Phase,
    target: Zone,
    report: Report
  }

  pure def validPhaseTransition(previous: Phase, current: Phase): bool =
    previous == current
    or ((previous == "idle" or previous == "returned") and current == "outbound")
    or (previous == "outbound" and current == "arrived")
    or (previous == "arrived" and current == "returning")
    or (previous == "returning" and current == "returned")

  pure val ZONES = Set("base", "middle", "enemy")
  pure val ALLIES = Set("left", "right")
  pure val SCOUTS = Set("one", "two", "three")
  pure val ACTIVE_PHASES = Set("outbound", "arrived", "returning")
  pure val COURIER_PHASES = Set("idle", "outbound", "arrived", "returning", "returned")
  pure val ALLY_SEES_ENEMY = true

  pure val EMPTY_ENEMY: EnemyInfo = {
    present: false,
    zone: "base",
    strength: 0,
    observedAt: -1
  }
  pure val EMPTY_ALLIES: Ally -> AllyInfo =
    ALLIES.mapBy(a => { zone: "base", observedAt: -1 })
  pure val EMPTY_REPORT: Report = {
    enemy: EMPTY_ENEMY,
    allies: EMPTY_ALLIES
  }
  pure val EMPTY_SCOUTS: Scout -> Courier =
    SCOUTS.mapBy(s => {
      phase: "idle",
      previousPhase: "idle",
      target: "base",
      report: EMPTY_REPORT
    })

  var courierLivenessMode: bool
  var now: int
  var enemyPresent: bool
  var enemyZone: Zone
  var enemyStrength: int
  var allyActualZones: Ally -> Zone
  var knownEnemy: EnemyInfo
  var knownAllies: Ally -> AllyInfo
  var receivedReports: Set[Report]
  var directSightHistory: Set[EnemyInfo]
  var enemyReportArrived: bool
  var generalEverSawEnemy: bool
  var scouts: Scout -> Courier
  var orderPhase: Phase
  var orderPreviousPhase: Phase
  var requestedOrder: Zone
  var orderBeforeIssue: Zone
  var activeOrder: Zone
  var orderEffective: bool

  val scoutCount = SCOUTS
    .filter(s => ACTIVE_PHASES.contains(scouts.get(s).phase))
    .size()

  pure def newerEnemy(current: EnemyInfo, incoming: EnemyInfo): EnemyInfo =
    if (incoming.observedAt >= current.observedAt) incoming else current

  pure def newerAllies(current: Ally -> AllyInfo, incoming: Ally -> AllyInfo): Ally -> AllyInfo =
    ALLIES.mapBy(a =>
      if (incoming.get(a).observedAt >= current.get(a).observedAt) incoming.get(a)
      else current.get(a)
    )

  pure def enemyMatchesSource(
    current: EnemyInfo,
    reports: Set[Report],
    directSightings: Set[EnemyInfo]
  ): bool =
    current == EMPTY_ENEMY
    or reports.exists(r => r.enemy == current)
    or directSightings.contains(current)

  pure def alliesMatchSource(
    current: Ally -> AllyInfo,
    reports: Set[Report]
  ): bool =
    ALLIES.forall(a =>
      current.get(a) == EMPTY_ALLIES.get(a)
      or reports.exists(r => r.allies.get(a) == current.get(a))
    )

  pure def enemyMatchesNewestSource(
    current: EnemyInfo,
    reports: Set[Report],
    directSightings: Set[EnemyInfo]
  ): bool = {
    val facts = reports.map(r => r.enemy).union(directSightings)
    if (facts.size() == 0) {
      current == EMPTY_ENEMY
    } else {
      facts.exists(f => f == current)
      and facts.forall(f => f.observedAt <= current.observedAt)
    }
  }

  pure def alliesMatchNewestSource(
    current: Ally -> AllyInfo,
    reports: Set[Report]
  ): bool =
    ALLIES.forall(a => {
      val facts = reports.map(r => r.allies.get(a))
      if (facts.size() == 0) {
        current.get(a) == EMPTY_ALLIES.get(a)
      } else {
        facts.exists(f => f == current.get(a))
        and facts.forall(f => f.observedAt <= current.get(a).observedAt)
      }
    })

  def reportAtNow: Report = {
    enemy: {
      present: enemyPresent,
      zone: enemyZone,
      strength: enemyStrength,
      observedAt: now
    },
    allies: ALLIES.mapBy(a => { zone: allyActualZones.get(a), observedAt: now })
  }

  def scoutAvailable(id: Scout): bool =
    not(ACTIVE_PHASES.contains(scouts.get(id).phase))

  def targetIsUnique(id: Scout, target: Zone): bool =
    SCOUTS.forall(other =>
      other == id
      or not(ACTIVE_PHASES.contains(scouts.get(other).phase))
      or scouts.get(other).target != target
    )

  action init: bool = all {
    courierLivenessMode' = false,
    now' = 0,
    enemyPresent' = true,
    enemyZone' = "enemy",
    enemyStrength' = 1,
    allyActualZones' = ALLIES.mapBy(a => "base"),
    knownEnemy' = EMPTY_ENEMY,
    knownAllies' = EMPTY_ALLIES,
    receivedReports' = Set(),
    directSightHistory' = Set(),
    enemyReportArrived' = false,
    generalEverSawEnemy' = false,
    scouts' = EMPTY_SCOUTS,
    orderPhase' = "idle",
    orderPreviousPhase' = "idle",
    requestedOrder' = "base",
    orderBeforeIssue' = "base",
    activeOrder' = "base",
    orderEffective' = false
  }

  action courierLivenessInit: bool = all {
    courierLivenessMode' = true,
    now' = 0,
    enemyPresent' = true,
    enemyZone' = "enemy",
    enemyStrength' = 1,
    allyActualZones' = ALLIES.mapBy(a => "base"),
    knownEnemy' = EMPTY_ENEMY,
    knownAllies' = EMPTY_ALLIES,
    receivedReports' = Set(),
    directSightHistory' = Set(),
    enemyReportArrived' = false,
    generalEverSawEnemy' = false,
    scouts' = EMPTY_SCOUTS.set("one", {
      phase: "outbound",
      previousPhase: "idle",
      target: "enemy",
      report: EMPTY_REPORT
    }),
    orderPhase' = "outbound",
    orderPreviousPhase' = "idle",
    requestedOrder' = "enemy",
    orderBeforeIssue' = "base",
    activeOrder' = "base",
    orderEffective' = false
  }

  action advanceTime: bool = all {
    now < 4,
    courierLivenessMode' = courierLivenessMode,
    now' = now + 1,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action moveEnemy(present: bool, zone: Zone, strength: int): bool = all {
    zone.in(ZONES),
    0 <= strength,
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = present,
    enemyZone' = zone,
    enemyStrength' = strength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action moveAlly(id: Ally, zone: Zone): bool = all {
    id.in(ALLIES),
    zone.in(ZONES),
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones.set(id, zone),
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action selfObserveEnemy: bool = all {
    enemyPresent,
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = newerEnemy(knownEnemy, {
      present: enemyPresent,
      zone: enemyZone,
      strength: enemyStrength,
      observedAt: now
    }),
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory.union(Set({
      present: enemyPresent,
      zone: enemyZone,
      strength: enemyStrength,
      observedAt: now
    })),
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = true,
    scouts' = scouts,
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action dispatchScout(id: Scout, target: Zone): bool = all {
    id.in(SCOUTS),
    target.in(ZONES),
    scoutAvailable(id),
    scoutCount < 2,
    targetIsUnique(id, target),
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts.set(id, {
      phase: "outbound",
      previousPhase: scouts.get(id).phase,
      target: target,
      report: reportAtNow
    }),
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action deliverScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "outbound",
      courierLivenessMode' = courierLivenessMode,
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = newerEnemy(knownEnemy, courier.report.enemy),
      knownAllies' = newerAllies(knownAllies, courier.report.allies),
      receivedReports' = receivedReports.union(Set(courier.report)),
      directSightHistory' = directSightHistory,
      enemyReportArrived' = true,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "arrived",
        previousPhase: courier.phase,
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      orderPreviousPhase' = orderPreviousPhase,
      requestedOrder' = requestedOrder,
      orderBeforeIssue' = orderBeforeIssue,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action returnScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "arrived",
      courierLivenessMode' = courierLivenessMode,
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = knownEnemy,
      knownAllies' = knownAllies,
      receivedReports' = receivedReports,
      directSightHistory' = directSightHistory,
      enemyReportArrived' = enemyReportArrived,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "returning",
        previousPhase: courier.phase,
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      orderPreviousPhase' = orderPreviousPhase,
      requestedOrder' = requestedOrder,
      orderBeforeIssue' = orderBeforeIssue,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action finishScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "returning",
      courierLivenessMode' = courierLivenessMode,
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = knownEnemy,
      knownAllies' = knownAllies,
      receivedReports' = receivedReports,
      directSightHistory' = directSightHistory,
      enemyReportArrived' = enemyReportArrived,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "returned",
        previousPhase: courier.phase,
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      orderPreviousPhase' = orderPreviousPhase,
      requestedOrder' = requestedOrder,
      orderBeforeIssue' = orderBeforeIssue,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action issueOrder(target: Zone): bool = all {
    target.in(ZONES),
    orderPhase == "idle" or orderPhase == "returned",
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "outbound",
    orderPreviousPhase' = orderPhase,
    requestedOrder' = target,
    orderBeforeIssue' = activeOrder,
    activeOrder' = activeOrder,
    orderEffective' = false
  }

  action deliverOrder: bool = all {
    orderPhase == "outbound",
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "arrived",
    orderPreviousPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = requestedOrder,
    orderEffective' = true
  }

  action returnOrder: bool = all {
    orderPhase == "arrived",
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "returning",
    orderPreviousPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action finishOrder: bool = all {
    orderPhase == "returning",
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    receivedReports' = receivedReports,
    directSightHistory' = directSightHistory,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "returned",
    orderPreviousPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action courierProgress: bool = any {
    {
      nondet id = oneOf(SCOUTS)
      deliverScout(id)
    },
    {
      nondet id = oneOf(SCOUTS)
      returnScout(id)
    },
    {
      nondet id = oneOf(SCOUTS)
      finishScout(id)
    },
    deliverOrder,
    returnOrder,
    finishOrder
  }

  action step: bool = if (courierLivenessMode) courierProgress else any {
    advanceTime,
    {
      nondet present = oneOf(Set(true, false))
      nondet zone = oneOf(ZONES)
      nondet strength = 0.to(1).oneOf()
      moveEnemy(present, zone, strength)
    },
    {
      nondet id = oneOf(ALLIES)
      nondet zone = oneOf(ZONES)
      moveAlly(id, zone)
    },
    selfObserveEnemy,
    {
      nondet id = oneOf(SCOUTS)
      nondet target = oneOf(ZONES)
      dispatchScout(id, target)
    },
    {
      nondet id = oneOf(SCOUTS)
      deliverScout(id)
    },
    {
      nondet id = oneOf(SCOUTS)
      returnScout(id)
    },
    {
      nondet id = oneOf(SCOUTS)
      finishScout(id)
    },
    {
      nondet target = oneOf(ZONES)
      issueOrder(target)
    },
    deliverOrder,
    returnOrder,
    finishOrder
  }

  val I1_unreportedEnemyHidden =
    enemyMatchesSource(knownEnemy, receivedReports, directSightHistory)
    and (
      not(knownEnemy.present)
      or (knownEnemy.observedAt >= 0 and (enemyReportArrived or generalEverSawEnemy))
    )

  val I2_friendlyDisplayNotAheadOfReport =
    ALLIES.forall(a =>
      knownAllies.get(a).observedAt <= now
      and (
        knownAllies.get(a) == EMPTY_ALLIES.get(a)
        or receivedReports.exists(r => r.allies.get(a) == knownAllies.get(a))
      )
    )

  val I3_staleReportsDoNotRollback =
    enemyMatchesNewestSource(knownEnemy, receivedReports, directSightHistory)
    and alliesMatchNewestSource(knownAllies, receivedReports)

  val I4_orderWaitsForCourier =
    (orderPhase != "outbound" or activeOrder == orderBeforeIssue)
    and (not(orderEffective) or activeOrder == requestedOrder)

  val I6_scoutLimitAndUniqueTargets =
    scoutCount <= 2
    and SCOUTS.forall(s => SCOUTS.forall(other =>
      s == other
      or not(
        ACTIVE_PHASES.contains(scouts.get(s).phase)
        and ACTIVE_PHASES.contains(scouts.get(other).phase)
      )
      or scouts.get(s).target != scouts.get(other).target
    ))

  temporal I5_couriersEventuallyReturn =
    always(
      SCOUTS.forall(s => COURIER_PHASES.contains(scouts.get(s).phase))
      and SCOUTS.forall(s =>
        validPhaseTransition(scouts.get(s).previousPhase, scouts.get(s).phase)
      )
      and COURIER_PHASES.contains(orderPhase)
      and validPhaseTransition(orderPreviousPhase, orderPhase)
    )
    and (
      (
        weakFair(deliverScout("one"), scouts)
        and weakFair(returnScout("one"), scouts)
        and weakFair(finishScout("one"), scouts)
        and weakFair(deliverScout("two"), scouts)
        and weakFair(returnScout("two"), scouts)
        and weakFair(finishScout("two"), scouts)
        and weakFair(deliverScout("three"), scouts)
        and weakFair(returnScout("three"), scouts)
        and weakFair(finishScout("three"), scouts)
        and weakFair(deliverOrder, orderPhase)
        and weakFair(returnOrder, orderPhase)
        and weakFair(finishOrder, orderPhase)
      )
      implies always(
        SCOUTS.forall(s =>
          (scouts.get(s).phase == "outbound"
            implies eventually(
              scouts.get(s).phase == "arrived"
              and eventually(
                scouts.get(s).phase == "returning"
                and eventually(scouts.get(s).phase == "returned")
              )
            ))
          and (scouts.get(s).phase == "arrived"
            implies eventually(
              scouts.get(s).phase == "returning"
              and eventually(scouts.get(s).phase == "returned")
            ))
          and (scouts.get(s).phase == "returning"
            implies eventually(scouts.get(s).phase == "returned"))
        )
        and (orderPhase == "outbound"
          implies eventually(
            orderPhase == "arrived"
            and eventually(
              orderPhase == "returning"
              and eventually(orderPhase == "returned")
            )
          ))
        and (orderPhase == "arrived"
          implies eventually(
            orderPhase == "returning"
            and eventually(orderPhase == "returned")
          ))
        and (orderPhase == "returning"
          implies eventually(orderPhase == "returned"))
      )
    )
}
