module info_separation_test {
  import info_separation.* from "./info-separation"

  action assertState(condition: bool): bool = all {
    assert(condition),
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
    orderPhase' = orderPhase,
    orderPreviousPhase' = orderPreviousPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  run scenarioATest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(assertState(
        ALLY_SEES_ENEMY
        and not(generalEverSawEnemy)
        and not(enemyReportArrived)
        and not(knownEnemy.present)
        and scouts.get("one").phase == "outbound"
      ))
  }

  run scenarioBTest = {
    init
      .then(issueOrder("enemy"))
      .then(assertState(
        orderPhase == "outbound"
        and not(orderEffective)
        and requestedOrder == "enemy"
        and activeOrder == "base"
      ))
  }

  run scenarioCTest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(advanceTime)
      .then(moveEnemy(true, "middle", 2))
      .then(moveAlly("left", "middle"))
      .then(dispatchScout("two", "middle"))
      .then(advanceTime)
      .then(deliverScout("two"))
      .then(moveEnemy(true, "base", 1))
      .then(moveAlly("left", "enemy"))
      .then(deliverScout("one"))
      .then(assertState(
        knownEnemy.observedAt == 1
        and knownEnemy.zone == "middle"
        and knownEnemy.strength == 2
        and knownAllies.get("left").observedAt == 1
        and knownAllies.get("left").zone == "middle"
        and enemyMatchesNewestSource(knownEnemy, receivedReports, directSightHistory)
        and alliesMatchNewestSource(knownAllies, receivedReports)
      ))
  }

  run scenarioDLimitTest = {
    init
      .then(dispatchScout("one", "middle"))
      .then(dispatchScout("two", "enemy"))
      .then(dispatchScout("three", "base").fail())
  }

  run duplicateScoutTargetTest = {
    init
      .then(dispatchScout("one", "middle"))
      .then(dispatchScout("two", "middle").fail())
  }

  run scoutReturnTest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(deliverScout("one"))
      .then(returnScout("one"))
      .then(finishScout("one"))
      .then(assertState(scouts.get("one").phase == "returned"))
  }

  run skipThenRedispatchTest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(issueOrder("enemy"))
      .then(buggySkipArrival)
      .then(assertState(
        scouts.get("one").phase == "returned"
        and scouts.get("one").previousPhase == "outbound"
        and orderPhase == "returned"
        and orderPreviousPhase == "outbound"
      ))
      .then(dispatchScout("one", "enemy"))
      .then(issueOrder("enemy"))
      .then(deliverScout("one"))
      .then(deliverOrder)
      .then(returnScout("one"))
      .then(returnOrder)
      .then(finishScout("one"))
      .then(finishOrder)
      .then(assertState(
        scouts.get("one").phase == "returned"
        and scouts.get("one").previousPhase == "returning"
        and orderPhase == "returned"
        and orderPreviousPhase == "returning"
      ))
  }

  run generalSightExceptionTest = {
    init
      .then(selfObserveEnemy)
      .then(assertState(
        knownEnemy.present
        and generalEverSawEnemy
        and not(enemyReportArrived)
      ))
  }

  action leakEnemy: bool = all {
    knownEnemy' = {
      present: enemyPresent,
      zone: enemyZone,
      strength: enemyStrength,
      observedAt: now
    },
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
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

  action leakAfterReportStep: bool = any {
    step,
    all {
      receivedReports.size() > 0,
      leakEnemy
    }
  }

  action leakStep: bool = any {
    step,
    leakEnemy
  }

  action buggyIssueOrder(target: Zone): bool = all {
    target.in(ZONES),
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
    activeOrder' = target,
    orderEffective' = false
  }

  action buggyAllyDisplay: bool = all {
    knownAllies' = knownAllies.set("left", {
      zone: allyActualZones.get("left"),
      observedAt: now
    }),
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
    knownEnemy' = knownEnemy,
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

  action buggyAllyDisplayStep: bool = any {
    step,
    all {
      receivedReports.size() > 0,
      allyActualZones.get("left") != knownAllies.get("left").zone,
      buggyAllyDisplay
    }
  }

  action buggyRollback: bool = all {
    knownEnemy' = scouts.get("one").report.enemy,
    knownAllies' = scouts.get("one").report.allies,
    courierLivenessMode' = courierLivenessMode,
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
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

  action buggyRollbackStep: bool = any {
    step,
    all {
      receivedReports.exists(r => r.enemy.observedAt == 0),
      receivedReports.exists(r => r.enemy.observedAt == 1),
      scouts.get("one").report.enemy.observedAt == 0,
      knownEnemy.observedAt == 1,
      buggyRollback
    }
  }

  action buggySkipArrival: bool = all {
    scouts.get("one").phase == "outbound",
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
    scouts' = scouts.set("one", {
      phase: "returned",
      previousPhase: scouts.get("one").phase,
      target: scouts.get("one").target,
      report: scouts.get("one").report
    }),
    orderPhase' = "returned",
    orderPreviousPhase' = orderPhase,
    requestedOrder' = requestedOrder,
    orderBeforeIssue' = orderBeforeIssue,
    activeOrder' = activeOrder,
    orderEffective' = orderEffective
  }

  action buggyArrivalSkipStep: bool = any {
    step,
    buggySkipArrival
  }

  action buggyOrderStep: bool = any {
    step,
    {
      nondet target = oneOf(ZONES)
      buggyIssueOrder(target)
    }
  }
}
