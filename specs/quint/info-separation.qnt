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
    target: Zone,
    report: Report
  }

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
    SCOUTS.mapBy(s => { phase: "idle", target: "base", report: EMPTY_REPORT })

  var now: int
  var enemyPresent: bool
  var enemyZone: Zone
  var enemyStrength: int
  var allyActualZones: Ally -> Zone
  var knownEnemy: EnemyInfo
  var knownAllies: Ally -> AllyInfo
  var newestEnemy: EnemyInfo
  var newestAllies: Ally -> AllyInfo
  var enemyReportArrived: bool
  var generalEverSawEnemy: bool
  var scouts: Scout -> Courier
  var orderPhase: Phase
  var requestedOrder: Zone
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

  pure def nextCourierPhase(phase: Phase): Phase =
    if (phase == "outbound") "arrived"
    else if (phase == "arrived") "returning"
    else if (phase == "returning") "returned"
    else phase

  pure def collectArrivingEnemy(current: EnemyInfo, courierMap: Scout -> Courier): EnemyInfo =
    SCOUTS.fold(current, (acc, s) =>
      if (courierMap.get(s).phase == "outbound")
        newerEnemy(acc, courierMap.get(s).report.enemy)
      else acc
    )

  pure def collectArrivingAllies(
    current: Ally -> AllyInfo,
    courierMap: Scout -> Courier
  ): Ally -> AllyInfo =
    SCOUTS.fold(current, (acc, s) =>
      if (courierMap.get(s).phase == "outbound")
        newerAllies(acc, courierMap.get(s).report.allies)
      else acc
    )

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
    now' = 0,
    enemyPresent' = true,
    enemyZone' = "enemy",
    enemyStrength' = 1,
    allyActualZones' = ALLIES.mapBy(a => "base"),
    knownEnemy' = EMPTY_ENEMY,
    knownAllies' = EMPTY_ALLIES,
    newestEnemy' = EMPTY_ENEMY,
    newestAllies' = EMPTY_ALLIES,
    enemyReportArrived' = false,
    generalEverSawEnemy' = false,
    scouts' = EMPTY_SCOUTS,
    orderPhase' = "idle",
    requestedOrder' = "base",
    activeOrder' = "base",
    orderEffective' = false
  }

  action courierLivenessInit: bool = all {
    now' = 0,
    enemyPresent' = true,
    enemyZone' = "enemy",
    enemyStrength' = 1,
    allyActualZones' = ALLIES.mapBy(a => "base"),
    knownEnemy' = EMPTY_ENEMY,
    knownAllies' = EMPTY_ALLIES,
    newestEnemy' = EMPTY_ENEMY,
    newestAllies' = EMPTY_ALLIES,
    enemyReportArrived' = false,
    generalEverSawEnemy' = false,
    scouts' = EMPTY_SCOUTS.set("one", {
      phase: "outbound",
      target: "enemy",
      report: EMPTY_REPORT
    }),
    orderPhase' = "outbound",
    requestedOrder' = "enemy",
    activeOrder' = "base",
    orderEffective' = false
  }

  action courierStep: bool = all {
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = collectArrivingEnemy(knownEnemy, scouts),
    knownAllies' = collectArrivingAllies(knownAllies, scouts),
    newestEnemy' = collectArrivingEnemy(newestEnemy, scouts),
    newestAllies' = collectArrivingAllies(newestAllies, scouts),
    enemyReportArrived' = if (enemyReportArrived) true
      else SCOUTS.exists(s => scouts.get(s).phase == "outbound"),
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = SCOUTS.mapBy(s => {
      phase: nextCourierPhase(scouts.get(s).phase),
      target: scouts.get(s).target,
      report: scouts.get(s).report
    }),
    orderPhase' = nextCourierPhase(orderPhase),
    requestedOrder' = requestedOrder,
    activeOrder' = if (orderPhase == "outbound") requestedOrder else activeOrder,
    orderEffective' = if (orderEffective) true else orderPhase == "outbound"
  }

  action advanceTime: bool = all {
    now < 4,
    now' = now + 1,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action moveEnemy(present: bool, zone: Zone, strength: int): bool = all {
    zone.in(ZONES),
    0 <= strength,
    now' = now,
    enemyPresent' = present,
    enemyZone' = zone,
    enemyStrength' = strength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action moveAlly(id: Ally, zone: Zone): bool = all {
    id.in(ALLIES),
    zone.in(ZONES),
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones.set(id, zone),
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action selfObserveEnemy: bool = all {
    enemyPresent,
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
    newestEnemy' = newerEnemy(newestEnemy, {
      present: enemyPresent,
      zone: enemyZone,
      strength: enemyStrength,
      observedAt: now
    }),
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = true,
    scouts' = scouts,
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action dispatchScout(id: Scout, target: Zone): bool = all {
    id.in(SCOUTS),
    target.in(ZONES),
    scoutAvailable(id),
    scoutCount < 2,
    targetIsUnique(id, target),
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts.set(id, {
      phase: "outbound",
      target: target,
      report: reportAtNow
    }),
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action deliverScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "outbound",
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = newerEnemy(knownEnemy, courier.report.enemy),
      knownAllies' = newerAllies(knownAllies, courier.report.allies),
      newestEnemy' = newerEnemy(newestEnemy, courier.report.enemy),
      newestAllies' = newerAllies(newestAllies, courier.report.allies),
      enemyReportArrived' = true,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "arrived",
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      requestedOrder' = requestedOrder,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action returnScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "arrived",
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = knownEnemy,
      knownAllies' = knownAllies,
      newestEnemy' = newestEnemy,
      newestAllies' = newestAllies,
      enemyReportArrived' = enemyReportArrived,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "returning",
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      requestedOrder' = requestedOrder,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action finishScout(id: Scout): bool = {
    val courier = scouts.get(id)
    all {
      id.in(SCOUTS),
      courier.phase == "returning",
      now' = now,
      enemyPresent' = enemyPresent,
      enemyZone' = enemyZone,
      enemyStrength' = enemyStrength,
      allyActualZones' = allyActualZones,
      knownEnemy' = knownEnemy,
      knownAllies' = knownAllies,
      newestEnemy' = newestEnemy,
      newestAllies' = newestAllies,
      enemyReportArrived' = enemyReportArrived,
      generalEverSawEnemy' = generalEverSawEnemy,
      scouts' = scouts.set(id, {
        phase: "returned",
        target: courier.target,
        report: courier.report
      }),
      orderPhase' = orderPhase,
      requestedOrder' = requestedOrder,
      activeOrder' = activeOrder,
      orderEffective' = orderEffective
    }
  }

  action issueOrder(target: Zone): bool = all {
    target.in(ZONES),
    orderPhase == "idle" or orderPhase == "returned",
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "outbound",
    requestedOrder' = target,
    activeOrder' = activeOrder,
    orderEffective' = false
  }

  action deliverOrder: bool = all {
    orderPhase == "outbound",
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "arrived",
    requestedOrder' = requestedOrder,
    activeOrder' = requestedOrder,
    orderEffective' = true
  }

  action returnOrder: bool = all {
    orderPhase == "arrived",
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "returning",
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action finishOrder: bool = all {
    orderPhase == "returning",
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
    knownAllies' = knownAllies,
    newestEnemy' = newestEnemy,
    newestAllies' = newestAllies,
    enemyReportArrived' = enemyReportArrived,
    generalEverSawEnemy' = generalEverSawEnemy,
    scouts' = scouts,
    orderPhase' = "returned",
    requestedOrder' = requestedOrder,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action step: bool = any {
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
    not(knownEnemy.present)
    or (knownEnemy.observedAt >= 0 and (enemyReportArrived or generalEverSawEnemy))

  val I2_friendlyDisplayNotAheadOfReport =
    ALLIES.forall(a =>
      knownAllies.get(a).observedAt <= now
      and knownAllies.get(a).observedAt <= newestAllies.get(a).observedAt
    )

  val I3_staleReportsDoNotRollback =
    knownEnemy == newestEnemy
    and ALLIES.forall(a => knownAllies.get(a) == newestAllies.get(a))

  val I4_orderWaitsForCourier =
    not(orderEffective) or orderPhase != "outbound"

  val I5_noCaptureAndLifecyclePhases =
    SCOUTS.forall(s => COURIER_PHASES.contains(scouts.get(s).phase))
    and COURIER_PHASES.contains(orderPhase)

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
    (weakFair(courierStep, scouts) and weakFair(courierStep, orderPhase))
    implies always(
      SCOUTS.forall(s =>
        (scouts.get(s).phase == "outbound" or scouts.get(s).phase == "arrived" or scouts.get(s).phase == "returning")
        implies eventually(scouts.get(s).phase == "returned")
      )
      and (
        (orderPhase == "outbound" or orderPhase == "arrived" or orderPhase == "returning")
        implies eventually(orderPhase == "returned")
      )
    )
}
