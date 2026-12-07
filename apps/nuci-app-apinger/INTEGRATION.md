# Apinger integration

Independent NuCI frontend for the standalone OpenWrt `apinger` backend. It uses
host configuration staging and the existing apply protocol. It does not load
LuCI code, its RPC object, its graph generator, or a CGI endpoint.

The target contract was checked on OpenWrt 25.12.0 armsr/armv8 with
`apinger 2015.04.09~78eb3287-r8` and `rrdtool1 1.0.50-r7`:

- An `interface` section's name identifies the corresponding logical network
  interface and procd instance. Instances default to enabled. Empty status and
  RRD update intervals default to 1 and 30 seconds.
- A `target` references an instance and a literal IPv4/IPv6 address. The default
  probe interval is one second; delay, loss and loss-delay sample windows are
  10, 50 and 20. Empty alarm selections use all three built-in alarms. Any
  explicit selection replaces that set with the selected alarm references.
- Custom `alarm_down`, `alarm_delay` and `alarm_loss` sections define timeout or
  low/high thresholds. Built-in names `down`, `delay` and `loss` are reserved.
- The native daemon writes pipe-delimited reports to
  `/var/run/apinger-<instance>.status`. Latency includes `ms`; loss can be empty
  while sample windows fill. A stopped instance can retain an older report.
- RRD-enabled targets write `/apinger/rrd/apinger-target-<target>.rrd`. Native
  RRDs use five-minute base buckets, even when the update interval is shorter.
  A new file can therefore have a recent last-update time and no complete
  averages yet. `rrdtool1` is a package dependency; CGI packages are unnecessary.

`nuci.apinger` supplies `status`, detached `service` controls, and `history`.
History accepts only configured RRD-enabled targets and four fixed periods,
refuses symlinked RRD paths, bounds file size and output rows, and executes fixed
`rrdtool fetch`/`last` argument arrays. Service start/restart validates option
bounds and references before invoking the stock init. Read-only users have no
configuration or service mutation methods.

Host tests exercise actual report/header formats, missing samples, IPv4/IPv6
validation, reference and threshold checks, service arguments and history file
restrictions. The browser test configures all alarm types, observes an actual
down alarm on an unreachable target, applies a reachable address and observes
ICMP replies, latency, cleared alarms and real RRD updates. It also renders both
history charts and restores the original configuration. Separate checks cover
German/Chinese, accessibility and a real read-only rpcd account.

IPv6 probes, physical interfaces, hotplug automation and long-term RRD retention
have not been exercised in the lab. The native init and daemon remain upstream
components.

Backend sources:
[OpenWrt package](https://github.com/openwrt/packages/tree/openwrt-25.12/net/apinger),
[pinned daemon](https://github.com/Jajcus/apinger/tree/78eb328721ba1a10571c19df95acddcb5f0c17c8).
