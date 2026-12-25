/** Page dictionary: filled by the pages i18n workstream. */
import type { EnglishEntry } from './core'

export const EN_PAGES: Record<string, EnglishEntry> = {
  // ---------------------------------------------------------------------------
  // Shared page strings
  // ---------------------------------------------------------------------------
  '管理员': 'Admin',
  '今日工作台': "Today's dashboard",
  '这里是今天的账号进度和需要你留意的事项。': 'Your account progress and things to watch today.',
  '{greeting}，{username}': '{greeting}, {username}',
  '夜深了': 'Working late',
  '早上好': 'Good morning',
  '下午好': 'Good afternoon',
  '晚上好': 'Good evening',
  '关键指标': 'Key metrics',
  '可用积分': 'Available points',
  '累计 {points}': 'Lifetime {points}',
  '近 30 天 {delta}': 'Last 30 days {delta}',
  '今日运行': 'Runs today',
  '成功 {count}': '{count} succeeded',
  '部分 {count}': '{count} partial',
  '失败 {count}': '{count} failed',
  '待处理 {count}': '{count} pending',
  '今天还没有运行记录': 'No runs yet today',
  '7 天成功率': '7-day success rate',
  '最近 7 天已结束的运行': 'Completed runs in the last 7 days',
  '需要处理': 'Needs attention',
  '{count} 个待人工处理': { one: '{count} needs attention', other: '{count} need attention' },
  '点击下方查看': 'See below',
  '{connected}/{total} 已连接': '{connected}/{total} connected',
  '全部账号都连接好了': 'All accounts connected',
  '今日账号进度': "Today's account progress",
  '按账号查看今天完成了哪些任务': 'See which tasks each account completed today',
  '管理账号': 'Manage accounts',
  '{done} / {total} 项已完成': '{done} / {total} completed',
  '还没有启用任务': 'No tasks enabled yet',
  '已停用': 'Disabled',
  '已启用': 'Enabled',
  '今日未运行': 'Not run today',
  '不参与调度': 'Not scheduled',
  '点击账号去处理': 'Open account to fix',
  '正在运行': 'Running',
  '点击查看详情': 'Click for details',
  '最近运行': 'Recent runs',
  '每一步的结果都能点开查看': 'Open any step to see its result',
  '全部记录': 'All runs',
  '还没有运行记录。点右上角的「立即运行」开始第一轮。':
    'No runs yet. Click "Run now" in the top right to start your first run.',
  '需要留意': 'Watch list',
  '账号、会话与下一次自动运行': 'Accounts, sessions, and the next scheduled run',
  '账号都连接好了': 'All accounts are connected',
  '没有需要人工处理的会话，今天可以放心。': "No sessions need your attention—you're all set for today.",
  '需要重新连接账号': 'Reconnect this account',
  '去处理': 'Resolve',
  '下次计划': 'Next schedule',
  '未安排': 'Not scheduled',
  '查看全部计划': 'View all schedules',
  '还没有启用的计划。': 'No enabled schedules yet.',
  '去创建计划': 'Create a schedule',
  '积分走势': 'Points trend',
  '近 30 天 · 运行后的积分快照': 'Last 30 days · points snapshots after runs',
  '详情': 'Details',
  '运行一次账号后，这里会出现积分走势。': 'Run an account once and its points trend will appear here.',
  '从第一个账号开始': 'Start with your first account',
  '把每天的 Rewards 任务，交给一个清晰的面板。': 'Put your daily Rewards tasks on one clear dashboard.',
  '添加账号，连接会话，然后运行一次。后续每次运行都有步骤、日志和积分快照可查；需要你出面时，它会停下来提醒你。':
    'Add an account, connect its session, and run it once. Every run after that leaves steps, logs, and points snapshots to review—and it pauses to let you know when it needs you.',
  '添加第一个账号': 'Add your first account',
  '添加账号': 'Add account',
  '连接会话': 'Connect session',
  '立即运行': 'Run now',
  '任务通过 Chromium 访问 Microsoft Rewards；先到账号详情点「连接账号」完成登录或校验。':
    'Tasks access Microsoft Rewards through Chromium. Open the account details and click "Connect account" to sign in or verify the session.',
  '今日进度': "Today's progress",
  '一切都在掌握中': "Everything's under control",

  // ---------------------------------------------------------------------------
  // AccountsPage
  // ---------------------------------------------------------------------------
  '登录窗口已打开，已自动打开远程登录桌面。':
    'The sign-in window opened, and the remote login desktop opened automatically.',
  '登录窗口已打开，但浏览器拦截了远程桌面弹窗。请点击页面上的「打开远程登录桌面」。':
    'The sign-in window opened, but the browser blocked the remote desktop popup. Click "Open remote login desktop" on this page.',
  '连接请求已发送': 'Connection request sent',
  '账号': 'Accounts',
  '你的 Rewards 账号': 'Your Rewards accounts',
  '每个账号有独立的会话与任务配置。连接状态会实时显示，账号资料和凭证只保存在当前服务的数据目录。':
    "Each account has its own session and task settings. Connection status updates live, and account details and credentials stay only in this server's data directory.",
  '还没有账号': 'No accounts yet',
  '添加一个 Microsoft Rewards 账号后，可以为它连接会话、启用任务并安排计划。':
    'Add a Microsoft Rewards account to connect its session, enable tasks, and schedule runs.',
  '登录在远程桌面中完成': 'Sign-in happens in a remote desktop',
  '点击账号旁的「连接」后，Chromium 会在服务器上的虚拟桌面中打开，并自动打开远程登录桌面（noVNC）；保存了密码的账号会自动尝试登录。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后账号会自动变为「已连接」；如果浏览器拦截了弹窗，可点下方链接打开。':
    'After you click "Connect" next to an account, Chromium opens in a virtual desktop on the server and the remote login desktop (noVNC) opens automatically. Accounts with a saved password try to sign in automatically. If a CAPTCHA, two-step verification, or autofill doesn\'t complete, finish signing in manually in the Chromium window on the remote desktop. Once signed in, the account automatically changes to "Connected". If the browser blocks the popup, use the link below to open it.',
  '打开远程登录桌面': 'Open remote login desktop',
  '搜索账号': 'Search accounts',
  '搜索名称或邮箱…': 'Search by name or email…',
  '共 {count} 个账号': { one: '{count} account', other: '{count} accounts' },
  '，匹配 {count} 个': ', {count} matching',
  '账号列表': 'Accounts',
  '状态': 'Status',
  '积分': 'Points',
  '上次运行': 'Last run',
  '操作': 'Actions',
  '没有匹配「{query}」的账号。': 'No accounts match "{query}".',
  '清空搜索': 'Clear search',
  '{count} 个任务已启用': { one: '{count} task enabled', other: '{count} tasks enabled' },
  '请先连接账号': 'Connect this account first',
  '不会参与运行': 'Excluded from runs',
  '可用': 'Available',
  '运行': 'Run',
  '连接': 'Connect',
  '编辑 {name}': 'Edit {name}',
  '查看 {name} 详情': 'View details for {name}',
  '查看账号详情': 'View account details',

  // ---------------------------------------------------------------------------
  // AccountDetailPage
  // ---------------------------------------------------------------------------
  '账号会话已断开': 'Account session disconnected',
  '账号已删除': 'Account deleted',
  '语言 {locale}': 'Language {locale}',
  '时区 {timezone}': 'Timezone {timezone}',
  '已保存密码': 'Password saved',
  '已保存 TOTP': 'TOTP saved',
  '连接账号': 'Connect account',
  '重新登录': 'Sign in again',
  '编辑账号': 'Edit account',
  '点击「连接账号」后，Chromium 会在服务器上的虚拟桌面中打开，并尝试用已保存的密码自动登录，同时自动打开远程登录桌面（noVNC）。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后本页会自动更新为「已连接」。登录窗口最长保留 10 分钟；如果浏览器拦截了弹窗，可点下方链接打开。':
    'After you click "Connect account", Chromium opens in a virtual desktop on the server and tries to sign in automatically with the saved password, while the remote login desktop (noVNC) opens automatically. If a CAPTCHA, two-step verification, or autofill doesn\'t complete, finish signing in manually in the Chromium window on the remote desktop. Once signed in, this page updates to "Connected". The sign-in window is kept for up to 10 minutes. If the browser blocked the popup, use the link below to open it.',
  '点击「连接账号」后，Chromium 会在服务器上的虚拟桌面中打开，同时自动打开远程登录桌面（noVNC）。如出现验证码、二次验证或自动填写未成功，请在远程桌面里的 Chromium 窗口中手动完成。登录成功后本页会自动更新为「已连接」。登录窗口最长保留 10 分钟；如果浏览器拦截了弹窗，可点下方链接打开。':
    'After you click "Connect account", Chromium opens in a virtual desktop on the server, and the remote login desktop (noVNC) opens automatically. If a CAPTCHA, two-step verification, or autofill doesn\'t complete, finish signing in manually in the Chromium window on the remote desktop. Once signed in, this page updates to "Connected". The sign-in window is kept for up to 10 minutes. If the browser blocked the popup, use the link below to open it.',
  '这个账号已停用': 'This account is disabled',
  '它不会参与计划调度或立即运行。到「编辑账号」里重新启用后，再连接并运行任务。':
    'It is skipped by schedules and manual runs. Re-enable it in "Edit account", then connect and run its tasks.',
  '需要你处理后再继续': 'Needs your attention to continue',
  '这个账号还没有连接': "This account isn't connected yet",
  '点击上方「连接账号」完成会话连接。连接成功后才可立即运行任务。':
    'Click "Connect account" above to connect the session. Tasks can run once it\'s connected.',
  '账号摘要': 'Account summary',
  '还没有运行记录': 'No runs yet',
  '已启用任务': 'Enabled tasks',
  '按账号时区计算每日完成': "Daily completion is calculated in the account's timezone",
  '任务设置': 'Task settings',
  '每个任务都可以单独开关和配置；修改后下一轮运行生效。':
    'Toggle and configure each task individually; changes take effect on the next run.',
  '任务目录还在加载': 'Task catalog is still loading',
  '如果没有自动出现，请刷新页面。': "If it doesn't appear, refresh the page.",
  '这个任务在本次版本里没有注册，可能来自更高版本。已保留它的配置。':
    "This task isn't registered in this version and may come from a newer version. Its settings have been kept.",
  '启用 {name}': 'Enable {name}',
  '这个账号最近的运行记录': "This account's recent runs",
  '这个账号还没有运行记录。': 'This account has no runs yet.',
  '连接与数据': 'Connection & data',
  '断开只会重置当前会话，不会删除账号。删除账号会一并移除它的运行历史与积分快照。':
    "Disconnecting only resets the current session; it doesn't delete the account. Deleting the account also removes its run history and points snapshots.",
  '断开账号会话': 'Disconnect session',
  '删除账号': 'Delete account',
  '断开账号会话？': 'Disconnect account session?',
  '断开「{name}」后，它的状态会变为待登录，计划会跳过它，直到你重新连接。':
    'After you disconnect "{name}", it will be marked as not signed in and schedules will skip it until you reconnect.',
  '断开会话': 'Disconnect',
  '删除账号「{name}」？': 'Delete account "{name}"?',
  '这会删除这个账号的任务配置、运行历史、积分快照和浏览器 profile，且无法恢复。':
    "This deletes the account's task settings, run history, points snapshots, and browser profile. It can't be undone.",
  '已启用「{name}」': 'Enabled "{name}"',
  '已停用「{name}」': 'Disabled "{name}"',
  '「{name}」的配置已保存': 'Saved settings for "{name}"',
  '已适配': 'Supported',
  '部分支持': 'Partially supported',
  '未适配': 'Not supported',
  '启用': 'Enable',
  '停用': 'Disable',
  '{action} {name}': '{action} {name}',
  '有尚未保存的修改': 'You have unsaved changes',
  '配置会在下一轮运行生效 · 完成日期按 {timezone} 计算':
    'Settings take effect on the next run · Completion dates use {timezone}',
  '保存配置': 'Save settings',

  // ---------------------------------------------------------------------------
  // TasksPage
  // ---------------------------------------------------------------------------
  '无需额外配置': 'No extra settings',
  '{label} 开': '{label}: on',
  '{label} 关': '{label}: off',
  '任务': 'Tasks',
  '任务目录': 'Task catalog',
  '选择要执行的动作，再为每个账号单独打开或调整参数。':
    'Choose the actions to run, then enable or adjust their parameters for each account.',
  '选择要执行的动作，再为每个账号单独打开或调整参数。每个账号的开关与配置互不影响。':
    "Choose the actions to run, then enable or adjust their parameters for each account. Each account's switches and settings are independent.",
  '还没有账号可以配置任务。先到': 'No accounts to configure yet. Go to the ',
  '账号页': 'Accounts page',
  '添加账号。': ' to add an account.',
  '可按账号配置': 'Configurable per account',
  '{enabled} / {total} 个账号已启用': {
    one: '{enabled} / {total} account enabled',
    other: '{enabled} / {total} accounts enabled',
  },
  '管理账号与配置': 'Manage accounts & settings',
  '管理「{name}」': 'Manage "{name}"',
  '管理任务': 'Manage task',
  '完成': 'Done',
  '这个任务的适配还不完整。': "Support for this task isn't complete yet.",
  '还没有账号。': 'No accounts yet. ',
  '去添加账号': 'Add an account',
  '{action} {account} 的{task}': '{action} {task} for {account}',
  '仅影响这个账号': 'Only affects this account',
  '这个任务没有可调参数。': 'This task has no adjustable parameters.',
  '已关闭。开启后这个账号才会执行它。': 'Off. This account will run it only after you enable it.',

  // ---------------------------------------------------------------------------
  // SchedulesPage
  // ---------------------------------------------------------------------------
  '计划已删除': 'Schedule deleted',
  '已为 {count} 个账号排队运行': {
    one: 'Queued a run for {count} account',
    other: 'Queued runs for {count} accounts',
  },
  '，跳过 {count} 个': ', {count} skipped',
  '没有账号被排队（跳过 {count} 个）。可能是账号未连接、已停用或正在运行。':
    'No accounts were queued ({count} skipped). They may not be connected, may be disabled, or may already be running.',
  '自动运行': 'Automation',
  '计划': 'Schedules',
  '用 cron、时区和随机错峰窗口安排自动运行。到点后每个已连接或可自动重新登录的启用账号会在窗口内各自触发，避免同时完成。':
    "Schedule automatic runs with cron, timezones, and a random stagger window. When due, each enabled account that is connected or can sign in again automatically is triggered at its own time within the window so they don't all run at once.",
  '新建计划': 'New schedule',
  '没有计划，先手动运行吧': 'No schedules yet—start with a manual run',
  '你可以创建一个计划，例如每天早上 08:00 给所有可执行的账号安排一轮任务，并让各账号在随机窗口内错开执行；在那之前，也可以随时在右上角点「立即运行」。':
    'You can create a schedule, for example to give all runnable accounts a round of tasks every morning at 08:00 and stagger them within a random window. Until then, you can click "Run now" in the top right at any time.',
  '新建第一个计划': 'Create your first schedule',
  '全部启用的目标账号': 'All enabled target accounts',
  '已删除账号': 'Deleted account',
  '各账号已启用的任务': 'Tasks enabled for each account',
  '错峰 {minutes} 分钟': 'Staggered over {minutes} min',
  '同时触发': 'Triggered together',
  '各账号下次运行时间': 'Next run time per account',
  '各账号下次运行': 'Next run per account',
  '暂无可执行的账号': 'No accounts available to run',
  '{action}计划 {name}': '{action} schedule {name}',
  '下次执行': 'Next run',
  '最近触发 {relative}': 'Last triggered {relative}',
  '这个计划还没有触发过': "This schedule hasn't triggered yet",
  '立即触发': 'Trigger now',
  '编辑计划 {name}': 'Edit schedule {name}',
  '删除计划 {name}': 'Delete schedule {name}',
  '计划按你设置的时区触发；浏览器里显示的时间会按同一个时区换算。即使计划已停用，也可以点「立即触发」手动运行一次。':
    'Schedules trigger in the timezone you set, and times shown in the browser are converted to that same timezone. Even when a schedule is disabled, you can click "Trigger now" to run it once manually.',
  '删除计划「{name}」？': 'Delete schedule "{name}"?',
  '删除计划？': 'Delete schedule?',
  '删除后不再自动触发。已经排队的运行和已有的运行记录不会受影响。':
    "Once deleted, it won't trigger automatically again. Runs already queued and existing run history are unaffected.",
  '删除计划': 'Delete schedule',

  // ---------------------------------------------------------------------------
  // RunsPage
  // ---------------------------------------------------------------------------
  '全部': 'All',
  '进行中': 'Active',
  '需处理': 'Needs attention',
  '已完成': 'Completed',
  '失败': 'Failed',
  '已取消': 'Canceled',
  '运行记录': 'Runs',
  '每一次运行，都有迹可循': 'Every run, fully traceable',
  '查看每个账号的步骤、日志、耗时与结果。进行中的运行会自动刷新，点开后可以看实时日志。':
    "See each account's steps, logs, duration, and result. Active runs refresh automatically; open one to watch its live log.",
  '连接账号后点「立即运行」，这里会显示每一步的执行结果、日志和耗时。':
    'Connect an account and click "Run now"; each step\'s result, logs, and duration will appear here.',
  '按运行状态筛选': 'Filter by run status',
  '按账号筛选': 'Filter by account',
  '全部账号': 'All accounts',
  '没有匹配当前筛选条件的运行。': 'No runs match the current filters.',
  '清除筛选条件': 'Clear filters',
  '运行按创建时间从新到旧排列。取消、重试与实时日志都在运行详情页；同一账号同一时间只会有一轮任务在排队或运行。':
    'Runs are sorted newest first by creation time. Cancel, retry, and live logs are on the run detail page. Only one run per account can be queued or running at a time.',

  // ---------------------------------------------------------------------------
  // RunDetailPage
  // ---------------------------------------------------------------------------
  '排队中': 'Queued',
  '等待前面的运行结束，轮到这个账号时就会自动开始。':
    'Waiting for the run ahead to finish; this account starts automatically when its turn comes.',
  '每一步的结果会实时出现在下面的时间线与日志里。':
    "Each step's result appears in real time in the timeline and log below.",
  '这轮任务全部完成。': 'All tasks in this run completed.',
  '部分完成': 'Partially completed',
  '这轮有任务成功，也有任务没有完成。': "Some tasks succeeded and some didn't complete in this run.",
  '运行失败': 'Run failed',
  '这轮任务没有完成。': "The tasks in this run didn't complete.",
  '需要你处理后继续': 'Needs your attention to continue',
  '账号需要人工处理后再继续。': 'The account needs manual attention before this run can continue.',
  '运行已取消': 'Run canceled',
  '这轮运行被取消了。': 'This run was canceled.',
  '被中断': 'Interrupted',
  '运行被中断': 'Run interrupted',
  '服务在运行过程中重启了。': 'The service restarted while this run was in progress.',
  '日志已结束': 'Log ended',
  '实时连接': 'Live',
  '连接中断，正在重试': 'Connection lost, retrying',
  '正在连接…': 'Connecting…',
  '已取消排队': 'Removed from queue',
  '已请求取消，正在停止当前任务…': 'Cancellation requested; stopping the current task…',
  '已创建一次新的运行': 'Created a new run',
  '日志已复制到剪贴板': 'Logs copied to clipboard',
  '复制失败，请检查浏览器剪贴板权限': "Copy failed. Check the browser's clipboard permissions.",
  '{account}的运行': "{account}'s run",
  '取消排队': 'Cancel queued run',
  '取消运行': 'Cancel run',
  '再次运行': 'Run again',
  '开始时间': 'Started',
  '尚未开始': 'Not started',
  '耗时': 'Duration',
  '去账号页处理': 'Handle on account page',
  '步骤时间线': 'Step timeline',
  '每个任务的开始、结束与结果': 'Start, end, and result of each task',
  '{done} / {total} 步完成': '{done} / {total} steps done',
  '这次运行没有记录步骤。': 'This run has no recorded steps.',
  '等待开始': 'Waiting to start',
  '{time} 开始': 'Started at {time}',
  '+{points} 积分': '+{points} points',
  '运行日志': 'Run log',
  '最后更新的日志在最下面': 'Most recent output is at the bottom',
  '自动滚动：开': 'Auto-scroll: on',
  '自动滚动：关': 'Auto-scroll: off',
  '复制日志': 'Copy logs',
  '正在等待这一步的日志…': 'Waiting for log output from this step…',
  '这次运行没有日志。': 'This run has no logs.',
  '{count} 行': { one: '{count} line', other: '{count} lines' },
  '步骤与日志来自持久化的运行记录': 'Steps and logs come from the persisted run record',
  '再次运行会创建一条新的记录；同一账号同一天已成功的任务会自动跳过。':
    'Running again creates a new record; tasks that already succeeded for this account today are skipped automatically.',

  // ---------------------------------------------------------------------------
  // PointsPage
  // ---------------------------------------------------------------------------
  '积分的来路，一目了然': 'See where your points come from',
  '积分快照在每轮运行结束后记录。这里能看出每个账号的走势与最近变化。':
    "Points snapshots are recorded after each run. See each account's trend and recent changes here.",
  '还没有积分可以展示': 'No points to show yet',
  '添加账号并运行一轮任务后，这里会出现积分走势与每次运行后的积分快照。':
    'Add an account and run a round of tasks; its points trend and post-run snapshots will appear here.',
  '{count} 个账号': { one: '{count} account', other: '{count} accounts' },
  '最近更新 {time}': 'Last updated {time}',
  '累计获得': 'Lifetime earned',
  '来自账号的累计积分字段': "From each account's lifetime points field",
  '{days} 天增长': '{days}-day growth',
  '从趋势首日到最新一条快照': 'From the first day in the trend to the latest snapshot',
  '日均增长': 'Daily average growth',
  '按选定区间近似估算': 'Approximate estimate for the selected range',
  '总积分走势': 'Total points trend',
  '按天汇总所有账号的可用积分；没有快照的日期会沿用最近一次读数。':
    'Available points for all accounts, summed by day; dates without a snapshot reuse the latest reading.',
  '积分时间范围': 'Points date range',
  '{days} 天': '{days} days',
  '正在更新 {days} 天数据…': 'Refreshing {days}-day data…',
  '区间最低': 'Range low',
  '区间最高': 'Range high',
  '最新读数': 'Latest reading',
  '还没有积分快照。运行一轮任务后，走势会从这里开始。':
    'No points snapshots yet. Run a round of tasks and the trend will start here.',
  '各账号积分': 'Points by account',
  '每个账号独立累计，点击账号可以看到任务设置与运行记录。':
    'Each account accumulates points separately; click an account to see its task settings and run history.',
  '更新于 {time}': 'Updated {time}',
  '还没有快照': 'No snapshot yet',
  '近 {days} 天变化': 'Change over {days} days',
  '最近积分快照': 'Recent points snapshots',
  '每轮已结束的运行会记录一条积分快照。': 'Each completed run records a points snapshot.',
  '最近 {count} 条': { one: 'Last {count} snapshot', other: 'Last {count} snapshots' },
  '还没有积分快照。': 'No points snapshots yet.',
  '时间': 'Time',
  '累计积分': 'Lifetime points',
  '来源': 'Source',
  '历史数据': 'Historical data',
  '运行后记录': 'Post-run record',

  // ---------------------------------------------------------------------------
  // NotificationsPage
  // ---------------------------------------------------------------------------
  '通知': 'Notifications',
  '让它来告诉你结果': 'Let it tell you the result',
  '运行成功、部分完成、失败或需要你处理时，把结果发送到 Server酱、PushPlus、企业微信、钉钉、飞书、Bark、ntfy、Gotify、PushDeer、Telegram、Discord、Slack、邮件或 Webhook。配置只在服务端加密保存，页面不会回显密钥。':
    'Send results to Server酱, PushPlus, WeCom, DingTalk, Feishu, Bark, ntfy, Gotify, PushDeer, Telegram, Discord, Slack, email, or a Webhook when a run succeeds, partially completes, fails, or needs your attention. Configuration is stored encrypted on the server only, and secrets are never shown again on this page.',
  '添加通知渠道': 'Add notification channel',
  '已向「{name}」发送测试通知': 'Sent a test notification to "{name}"',
  '通知渠道已删除': 'Notification channel deleted',
  '还没有通知渠道': 'No notification channels yet',
  '添加一个渠道，之后就不用一直盯着运行记录。失败或需要你处理时，它会来通知你。':
    "Add a channel and you won't have to keep watching run history. It will notify you when a run fails or needs your attention.",
  '添加第一个渠道': 'Add your first channel',
  '企业微信机器人': 'WeCom bot',
  '钉钉机器人': 'DingTalk bot',
  '飞书机器人': 'Feishu bot',
  '邮件（SMTP）': 'Email (SMTP)',
  '已配置 {count} 个字段': { one: '{count} field configured', other: '{count} fields configured' },
  '{action}渠道 {name}': '{action} channel {name}',
  '通知事件': 'Notification events',
  '未订阅任何事件，只能手动发送测试': 'No events subscribed; manual tests only',
  '配置已加密保存，不在页面回显': 'Stored encrypted; secrets are never shown on this page',
  '发送测试': 'Send test',
  '编辑通知渠道 {name}': 'Edit notification channel {name}',
  '删除通知渠道 {name}': 'Delete notification channel {name}',
  '通知由服务端在每轮运行结束后异步发送，最多等待约 8 秒（SMTP 为 15 秒）且不会改变运行结果。目前支持 {types}。':
    "Notifications are sent asynchronously by the server after each run, waiting up to about 8 seconds (15 for SMTP), and don't change the run result. Currently supported: {types}.",
  '删除通知渠道「{name}」？': 'Delete notification channel "{name}"?',
  '删除通知渠道？': 'Delete notification channel?',
  '删除后，这个渠道不会再收到任何运行事件；已发送的消息不会受影响。':
    "Once deleted, this channel won't receive any run events; messages already sent are unaffected.",
  '删除渠道': 'Delete channel',
  '运行成功': 'Run succeeded',
  '需要人工处理': 'Needs attention',

  // ---------------------------------------------------------------------------
  // NotFoundPage
  // ---------------------------------------------------------------------------
  '这一页不在路线里': "This page isn't on the map",
  '地址可能写错了，或者页面已经被移走。回到概览，继续看账号和任务。':
    'The address may be wrong, or the page has moved. Head back to Overview to keep an eye on your accounts and tasks.',
  '返回概览': 'Back to Overview',

  // ---------------------------------------------------------------------------
  // Label maps from contracts / format / notification constants
  // ---------------------------------------------------------------------------
  '已连接': 'Connected',
  '待登录': 'Not signed in',
  '需人工处理': 'Needs attention',
  '已过期': 'Expired',
  '运行中': 'Running',
  '等待中': 'Waiting',
  '执行中': 'Running',
  '已跳过': 'Skipped',
  '待人工处理': 'Needs attention',
  '手动': 'Manual',
  '定时': 'Scheduled',
  '重试': 'Retry',
  'Webhook': 'Webhook',
  'Server酱': 'Server酱',
  'PushPlus': 'PushPlus',
  'Bark': 'Bark',
  'ntfy': 'ntfy',
  'Gotify': 'Gotify',
  'PushDeer': 'PushDeer',
  'Telegram': 'Telegram',
  'Discord': 'Discord',
  'Slack': 'Slack',
}
