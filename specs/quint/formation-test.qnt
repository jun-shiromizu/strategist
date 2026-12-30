module formation_test {
  import formation.* from "./formation"

  action keepState: bool = all {
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    unitListEnemyRows' = unitListEnemyRows,
    startScreen' = startScreen,
    battleLog' = battleLog
  }

  action assertState(condition: bool): bool = all {
    assert(condition),
    keepState
  }

  action startBattle: bool = advancePhase.then(advancePhase)

  // 開始前の面は、どの敵編成でも同一（軍団数・配分が表示から推測できない）。
  run noFormationVisibleBeforeBattleTest = {
    initWith(0)
      .then(assertState(
        knownState == Set()
        and unitListEnemyRows == 0
        and startScreen == Set()
        and battleLog == Set()
      ))
  }

  run noFormationVisibleForDispersedTest = {
    initWith(2)
      .then(assertState(
        knownState == Set()
        and unitListEnemyRows == 0
        and startScreen == Set()
        and battleLog == Set()
        and I9_enemyFormationWaitsForReport
      ))
      .then(startBattle)
      .then(assertState(
        knownState == Set()
        and unitListEnemyRows == 0
        and startScreen == Set()
        and battleLog == Set(battleStartFact)
        and I9_enemyFormationWaitsForReport
      ))
  }

  // 報告前は、報告が飛んでいる間も何も現れない。
  run pendingReportRevealsNothingTest = {
    initWith(1)
      .then(startBattle)
      .then(dispatchReport(0))
      .then(dispatchReport(2))
      .then(assertState(
        pendingReports == Set(0, 2)
        and knownState == Set()
        and unitListEnemyRows == 0
        and battleLog == Set(battleStartFact)
        and I9_enemyFormationWaitsForReport
      ))
  }

  // 報告が届いた軍団だけが現れ、件数は届いた軍団数（総数ではない）。
  run deliveredReportRevealsOnlyThatCorpsTest = {
    initWith(0)
      .then(startBattle)
      .then(dispatchReport(0))
      .then(deliverReport(0))
      .then(assertState(
        knownState == Set(corpsFact(0), strengthOf(0, 4), generalOf(0))
        and unitListEnemyRows == 1
        and battleLog == Set(battleStartFact, corpsFact(0))
        and startScreen == Set()
        and I9_enemyFormationWaitsForReport
      ))
  }

  // 分散型と集中型で、同じ報告列の後の件数は同じ（総軍団数が件数から分からない）。
  run sameRowsForDifferentCorpsCountTest = {
    initWith(2)
      .then(startBattle)
      .then(dispatchReport(0))
      .then(deliverReport(0))
      .then(assertState(unitListEnemyRows == 1 and I9_enemyFormationWaitsForReport))
      .then(initWith(1))
      .then(startBattle)
      .then(dispatchReport(0))
      .then(deliverReport(0))
      .then(assertState(unitListEnemyRows == 1 and I9_enemyFormationWaitsForReport))
  }

  run allPatternsAreValidFormationsTest = {
    initWith(0).then(assertState(formationIsValid))
      .then(initWith(1)).then(assertState(formationIsValid))
      .then(initWith(2)).then(assertState(formationIsValid))
      .then(initWith(3)).then(assertState(formationIsValid))
  }

  // 以下は意図的な誤実装。不変条件9の反例を返さなければならない（検査が空虚でないことの確認）。

  // 開始画面の説明文に「N対N」相当の軍団数を出す。
  action leakStartScreenCountStep: bool = all {
    startScreen' = Set(corpsCountFact(enemyAlloc.keys().size())),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    unitListEnemyRows' = unitListEnemyRows,
    battleLog' = battleLog
  }

  // 部隊一覧に未発見の敵の枠も含め、件数から軍団数が分かる。
  action leakUnitListRowsStep: bool = all {
    unitListEnemyRows' = enemyAlloc.keys().size(),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    startScreen' = startScreen,
    battleLog' = battleLog
  }

  // 戦況記録に敵の総軍団数を書く。
  action leakBattleLogCountStep: bool = all {
    battleLog' = battleLog.union(Set(corpsCountFact(enemyAlloc.keys().size()))),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    unitListEnemyRows' = unitListEnemyRows,
    startScreen' = startScreen
  }

  // 報告前に実際の編成（存在・兵力・武将）を既知状態へ直接コピーする。
  action leakKnownFormationStep: bool = all {
    knownState' = knownState.union(reportedFacts(enemyAlloc.keys(), enemyAlloc)),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    unitListEnemyRows' = unitListEnemyRows,
    startScreen' = startScreen,
    battleLog' = battleLog
  }

  // 一部の軍団の報告が届いた時点で、残りの軍団の兵力配分まで既知状態に出す。
  action leakAllocationOnReportStep: bool = any {
    advancePhase,
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    dispatchReport(c),
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    all {
      pendingReports.contains(c),
      pendingReports' = pendingReports.exclude(Set(c)),
      arrivedReports' = arrivedReports.union(Set(c)),
      enemyAlloc' = enemyAlloc,
      phase' = phase,
      knownState' = renderKnown(arrivedReports.union(Set(c)), enemyAlloc)
        .union(enemyAlloc.keys().map(k => strengthOf(k, enemyAlloc.get(k)))),
      unitListEnemyRows' = renderRows(arrivedReports.union(Set(c))),
      startScreen' = renderStartScreen,
      battleLog' = renderLog(arrivedReports.union(Set(c)), enemyAlloc, phase)
    }
  }

  // 報告が飛んでいる間に、対象軍団の武将を先に既知状態へ出す。
  action leakGeneralOnDispatchStep: bool = any {
    advancePhase,
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    all {
      phase == "battle",
      enemyAlloc.keys().contains(c),
      not(pendingReports.contains(c)),
      not(arrivedReports.contains(c)),
      pendingReports' = pendingReports.union(Set(c)),
      knownState' = knownState.union(Set(generalOf(c))),
      enemyAlloc' = enemyAlloc,
      phase' = phase,
      arrivedReports' = arrivedReports,
      unitListEnemyRows' = unitListEnemyRows,
      startScreen' = startScreen,
      battleLog' = battleLog
    },
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    deliverReport(c)
  }

  // 同じ報告でも未報告の編成（軍団数）によって表示の有無を変える。包含判定では検出できない漏れ。
  action leakVisibilityByCorpsCountStep: bool = any {
    advancePhase,
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    dispatchReport(c),
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    all {
      pendingReports.contains(c),
      pendingReports' = pendingReports.exclude(Set(c)),
      arrivedReports' = arrivedReports.union(Set(c)),
      enemyAlloc' = enemyAlloc,
      phase' = phase,
      knownState' = if (enemyAlloc.keys().size() == 3) renderKnown(arrivedReports.union(Set(c)), enemyAlloc) else Set(),
      unitListEnemyRows' = renderRows(arrivedReports.union(Set(c))),
      startScreen' = renderStartScreen,
      battleLog' = renderLog(arrivedReports.union(Set(c)), enemyAlloc, phase)
    }
  }
}
