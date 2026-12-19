module info_separation_test {
  import info_separation.* from "./info-separation"

  action assertState(condition: bool): bool = all {
    keepHardView,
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

  run scenarioETest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(moveScout("one", "enemy"))
      .then(scoutTurnBack("one"))
      .then(assertState(
        scouts.get("one").phase == "outbound"
        and scoutActual.get("one").zone == "enemy"
        and scoutActual.get("one").turnedBack
        and not(enemyReportArrived)
        and not(knownEnemy.present)
        and not(knownScouts.get("one").positionShown)
        and not(knownScouts.get("one").turnBackShown)
        and I7_scoutAndOrderFactsWaitForReport
      ))
      .then(deliverScout("one"))
      .then(assertState(
        knownEnemy.present
        and knownScouts.get("one").turnBackShown
        and not(knownScouts.get("one").positionShown)
        and I7_scoutAndOrderFactsWaitForReport
      ))
  }

  run scenarioFTest = {
    init
      .then(issueOrder("enemy"))
      .then(deliverOrder)
      .then(assertState(
        orderEffective
        and activeOrder == "enemy"
        and orderPhase == "arrived"
        and not(knownOrderDelivered)
        and not(knownOrderPositionShown)
        and I7_scoutAndOrderFactsWaitForReport
      ))
      .then(returnOrder)
      .then(assertState(not(knownOrderDelivered) and I7_scoutAndOrderFactsWaitForReport))
      .then(finishOrder)
      .then(assertState(
        orderPhase == "returned"
        and knownOrderDelivered
        and I7_scoutAndOrderFactsWaitForReport
      ))
  }

  run redispatchClearsScoutViewTest = {
    init
      .then(dispatchScout("one", "enemy"))
      .then(moveScout("one", "enemy"))
      .then(scoutTurnBack("one"))
      .then(deliverScout("one"))
      .then(returnScout("one"))
      .then(finishScout("one"))
      .then(dispatchScout("one", "middle"))
      .then(assertState(
        not(knownScouts.get("one").turnBackShown)
        and not(scoutActual.get("one").turnedBack)
        and I7_scoutAndOrderFactsWaitForReport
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
    keepHardView,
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
    keepHardView,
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
    keepHardView,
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
    keepHardView,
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
    keepHardView,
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

  // 派遣中の斥候の実位置または引き返しを、報告未着のまま既知状態へ出す漏れ
  action leakScoutView(position: bool, turnBack: bool): bool = all {
    knownOrderPositionShown' = knownOrderPositionShown,
    scouts.get("one").phase == "outbound",
    scoutActual.get("one").turnedBack or not(turnBack),
    knownScouts' = knownScouts.set("one", {
      positionShown: position,
      positionZone: scoutActual.get("one").zone,
      turnBackShown: turnBack
    }),
    scoutActual' = scoutActual,
    knownOrderDelivered' = knownOrderDelivered,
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

  action leakScoutPositionStep: bool = any {
    step,
    leakScoutView(true, false)
  }

  action leakScoutTurnBackStep: bool = any {
    step,
    leakScoutView(false, true)
  }

  // 命令伝令の部隊到着時点で到達を既知にする漏れ（到着バナー相当）
  action leakOrderArrival: bool = all {
    knownOrderPositionShown' = knownOrderPositionShown,
    orderPhase == "outbound",
    knownOrderDelivered' = true,
    scoutActual' = scoutActual,
    knownScouts' = knownScouts,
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

  action leakOrderArrivalStep: bool = any {
    step,
    leakOrderArrival
  }

  // 帰還報告前に命令伝令の位置マーカーを出す漏れ
  action leakOrderPosition: bool = all {
    orderPhase == "outbound" or orderPhase == "arrived" or orderPhase == "returning",
    knownOrderPositionShown' = true,
    knownOrderDelivered' = knownOrderDelivered,
    scoutActual' = scoutActual,
    knownScouts' = knownScouts,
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

  action leakOrderPositionStep: bool = any {
    step,
    leakOrderPosition
  }
}
