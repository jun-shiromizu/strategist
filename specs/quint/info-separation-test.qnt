module info_separation_test {
  import info_separation.* from "./info-separation"

  action assertState(condition: bool): bool = all {
    assert(condition),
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
    orderPhase' = orderPhase,
    requestedOrder' = requestedOrder,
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
        and newestEnemy == knownEnemy
        and newestAllies.get("left") == knownAllies.get("left")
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
    now' = now,
    enemyPresent' = enemyPresent,
    enemyZone' = enemyZone,
    enemyStrength' = enemyStrength,
    allyActualZones' = allyActualZones,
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

  action leakStep: bool = any {
    step,
    leakEnemy
  }
}
