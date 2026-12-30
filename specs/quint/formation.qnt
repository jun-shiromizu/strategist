// 不変条件9：敵編成（軍団数・兵力配分・武将）の情報分離（ハード）。
// 兵力は100を1単位とする。総兵力TOTALは固定、敵編成は4パターンから開始時に選ばれる。
// プレイヤーに見える面（既知状態・部隊一覧・開始画面・戦況記録）は、到着済み報告と
// 中立の事実だけから描画する。実際の編成（enemyAlloc）は描画に使わない。
module formation {
  type Fact = {
    kind: str,
    corps: int,
    value: int
  }

  val TOTAL = 6
  val MAX_CORPS = 6

  // 軍団番号は武将プールの能力順（小さいほど強い）と一致し、軍団iの武将は番号iとする。
  val PATTERNS: int -> (int -> int) = Map(
    0 -> Map(0 -> 4, 1 -> 2),
    1 -> Map(0 -> 2, 1 -> 2, 2 -> 2),
    2 -> Map(0 -> 1, 1 -> 1, 2 -> 1, 3 -> 1, 4 -> 1, 5 -> 1),
    3 -> Map(0 -> 2, 1 -> 1, 2 -> 1, 3 -> 1, 4 -> 1)
  )

  // 実際の敵編成：軍団番号 -> 兵力。プレイヤーには見えない。
  var enemyAlloc: int -> int
  var phase: str
  // 派遣済みで本陣に未到着の報告（対象の軍団番号）。
  var pendingReports: Set[int]
  // 本陣に到着済みの報告（対象の軍団番号）。
  var arrivedReports: Set[int]
  // プレイヤーの面。
  var knownState: Set[Fact]
  var unitListEnemyRows: int
  var startScreen: Set[Fact]
  var battleLog: Set[Fact]

  pure def corpsFact(c: int): Fact = { kind: "exists", corps: c, value: 0 }
  pure def strengthOf(c: int, s: int): Fact = { kind: "strength", corps: c, value: s }
  pure def generalOf(c: int): Fact = { kind: "general", corps: c, value: c }
  pure def corpsCountFact(n: int): Fact = { kind: "corpsCount", corps: 0, value: n }
  pure def totalStrengthFact(n: int): Fact = { kind: "totalStrength", corps: 0, value: n }
  pure val battleStartFact: Fact = { kind: "battleStart", corps: 0, value: 0 }

  // 到着済み報告が根拠になる事実。報告が運ぶのは対象軍団の存在・兵力・武将だけ。
  pure def reportedFacts(arrived: Set[int], alloc: int -> int): Set[Fact] =
    arrived.map(c => corpsFact(c))
      .union(arrived.map(c => strengthOf(c, alloc.get(c))))
      .union(arrived.map(c => generalOf(c)))

  pure def allowedFacts(arrived: Set[int], alloc: int -> int): Set[Fact] =
    reportedFacts(arrived, alloc).union(Set(battleStartFact))

  // 正しい描画：到着済み報告だけから作る。allocは到着済みの軍団の値を引くためだけに使う。
  pure def renderKnown(arrived: Set[int], alloc: int -> int): Set[Fact] =
    reportedFacts(arrived, alloc)

  pure def renderRows(arrived: Set[int]): int = arrived.size()

  pure val renderStartScreen: Set[Fact] = Set()

  pure def renderLog(arrived: Set[int], alloc: int -> int, p: str): Set[Fact] =
    arrived.map(c => corpsFact(c)).union(if (p == "battle") Set(battleStartFact) else Set())

  action initWith(p: int): bool = all {
    enemyAlloc' = PATTERNS.get(p),
    phase' = "formation",
    pendingReports' = Set(),
    arrivedReports' = Set(),
    knownState' = renderKnown(Set(), PATTERNS.get(p)),
    unitListEnemyRows' = renderRows(Set()),
    startScreen' = renderStartScreen,
    battleLog' = renderLog(Set(), PATTERNS.get(p), "formation")
  }

  action init = {
    nondet p = PATTERNS.keys().oneOf()
    initWith(p)
  }

  action advancePhase: bool = all {
    phase != "battle",
    phase' = if (phase == "formation") "orders" else "battle",
    enemyAlloc' = enemyAlloc,
    pendingReports' = pendingReports,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    unitListEnemyRows' = unitListEnemyRows,
    startScreen' = renderStartScreen,
    battleLog' = renderLog(arrivedReports, enemyAlloc, if (phase == "orders") "battle" else phase)
  }

  // 戦闘中の斥候・伝令の派遣。実在する軍団の観測だけが報告になる。
  action dispatchReport(c: int): bool = all {
    phase == "battle",
    enemyAlloc.keys().contains(c),
    not(pendingReports.contains(c)),
    not(arrivedReports.contains(c)),
    pendingReports' = pendingReports.union(Set(c)),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    arrivedReports' = arrivedReports,
    knownState' = knownState,
    unitListEnemyRows' = unitListEnemyRows,
    startScreen' = startScreen,
    battleLog' = battleLog
  }

  action deliverReport(c: int): bool = all {
    pendingReports.contains(c),
    pendingReports' = pendingReports.exclude(Set(c)),
    arrivedReports' = arrivedReports.union(Set(c)),
    enemyAlloc' = enemyAlloc,
    phase' = phase,
    knownState' = renderKnown(arrivedReports.union(Set(c)), enemyAlloc),
    unitListEnemyRows' = renderRows(arrivedReports.union(Set(c))),
    startScreen' = renderStartScreen,
    battleLog' = renderLog(arrivedReports.union(Set(c)), enemyAlloc, phase)
  }

  action step = any {
    advancePhase,
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    dispatchReport(c),
    nondet c = 0.to(MAX_CORPS - 1).oneOf()
    deliverReport(c)
  }

  // 不変条件9（ハード）。面ごとに分けて、反例がどの経路の漏れか分かるようにする。
  val I9a_knownStateOnlyReported: bool =
    knownState.forall(f => allowedFacts(arrivedReports, enemyAlloc).contains(f))

  // 部隊一覧の敵の件数は到着済み報告の軍団数に等しい。未発見分の枠や総数を含めない。
  val I9b_unitListOnlyReported: bool =
    unitListEnemyRows == arrivedReports.size()

  // 開始画面（説明文を含む）は敵の軍団数・兵力配分・武将に触れない。
  val I9c_startScreenHidesFormation: bool =
    startScreen.forall(f => allowedFacts(arrivedReports, enemyAlloc).contains(f))

  val I9d_battleLogOnlyReported: bool =
    battleLog.forall(f => allowedFacts(arrivedReports, enemyAlloc).contains(f))

  val I9_enemyFormationWaitsForReport: bool = and {
    I9a_knownStateOnlyReported,
    I9b_unitListOnlyReported,
    I9c_startScreenHidesFormation,
    I9d_battleLogOnlyReported
  }

  // 敵編成パターン自体の健全性（不変条件ではない）。
  val formationIsValid: bool = and {
    enemyAlloc.keys().size() >= 2,
    enemyAlloc.keys().size() <= MAX_CORPS,
    enemyAlloc.keys().forall(c => enemyAlloc.get(c) >= 1),
    enemyAlloc.keys().fold(0, (acc, c) => acc + enemyAlloc.get(c)) == TOTAL
  }
}
