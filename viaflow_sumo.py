"""ViaFlow local SUMO runner. Python 3.10+, standard library only."""

import argparse
import hashlib
import io
import json
import math
import re
import shutil
import subprocess
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LIMIT = 24 * 1024 * 1024
TAGS = {
    "net": "location type restriction edge lane neigh junction request connection tlLogic phase prohibition roundabout",
    "routes": "vType route vehicle flow trip stop",
    "additional": "busStop access vType route tlLogic phase",
    "nodes": "node",
    "edges": "edge",
    "connections": "connection",
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def files(payload):
    # Never extract paths supplied by the archive.
    result = {}
    with zipfile.ZipFile(io.BytesIO(payload)) as z:
        size = 0
        seen = set()
        require(len(z.infolist()) <= 512, "ZIP 文件过多")
        for f in z.infolist():
            name = f.filename.rstrip("/")
            size += f.file_size
            require(size <= LIMIT, "ZIP 解压超过 24 MiB")
            require(
                not re.search(r"[\\:\x00-\x1f]", name)
                and all(p not in ("", ".", "..") for p in name.split("/"))
                and name.casefold() not in seen,
                "非法路径或重名文件",
            )
            seen.add(name.casefold())
            if not f.is_dir():
                result[name] = z.read(f)
    return result


def xml(data, tag):
    s = data.decode("utf-8-sig")
    require(
        not re.search("<!(DOCTYPE|ENTITY)", s, re.I) and "\0" not in s, "禁止外部声明"
    )
    root = ET.fromstring(s)
    require(root.tag == tag, f"需要 <{tag}>")
    if tag == "configuration":
        return root  # Only the three input lists are read. Never launch this config.
    for e in root.iter():
        require(
            e is root or e.tag in TAGS[tag].split(), f"仅原件保留，不支持运行 <{e.tag}>"
        )
        e.attrib.pop(
            "{http://www.w3.org/2001/XMLSchema-instance}noNamespaceSchemaLocation", None
        )
        for key in e.attrib:
            require(
                not re.search("file|href|output|path|url|^\\{", key, re.I),
                f"不支持外部引用 {key}",
            )
        if e.tag == "location":
            # No coordinate projection or external projection grids at runtime.
            e.set("projParameter", "!")
        if e.tag == "tlLogic":
            require(e.get("type") == "static", "仅支持定周期灯控")
    return root


def save_xml(root, path):
    ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def import_inputs(source, entry, work):
    cfg = xml(source[entry], "configuration")
    require(
        len(cfg.findall("input")) == 1 and not cfg.findall(".//include"),
        "需单一 input，不能嵌套引用",
    )
    allowed = ["net-file", "route-files", "additional-files"]
    require(all(e.tag in allowed for e in cfg.find("input")), "不支持的 input 配置")

    def refs(key):
        nodes = cfg.findall("input/" + key)
        require(len(nodes) <= 1, f"重复配置 {key}")
        if not nodes:
            return []
        result = []
        for name in nodes[0].get("value", "").split(","):
            parts = entry.split("/")[:-1]
            name = name.strip().replace("\\", "/")
            require(
                name and not name.startswith("/") and ":" not in name, "禁止绝对路径"
            )
            for p in name.split("/"):
                if p == "..":
                    require(parts, "引用越界")
                    parts.pop()
                elif p not in ("", "."):
                    parts.append(p)
            path = "/".join(parts)
            require(path in source, "缺少 " + path)
            result.append(source[path])
        return result

    nets, routes, extra = map(refs, allowed)
    require(len(nets) == 1 and routes, "需要一个路网和路线文件")
    net = xml(nets[0], "net")
    for i, data in enumerate(routes):
        save_xml(xml(data, "routes"), work / f"routes{i}.xml")
    additions = []
    for i, data in enumerate(extra):
        additions.append(xml(data, "additional"))
        save_xml(additions[-1], work / f"extra{i}.xml")
    return net, len(routes), additions


def link(e):
    return " ".join(e.attrib[k] for k in ("from", "fromLane", "to", "toLane"))


def apply_signals(net, expected, signals):
    actual = [e for e in net.findall("connection") if not e.get("from").startswith(":")]
    require(
        sorted(map(link, actual)) == sorted(map(link, expected)),
        "转换后车道连接与预览不符",
    )
    require(
        set(signals) == {e.get("id") for e in net.findall("tlLogic")}, "信号节点不匹配"
    )
    mapping = {}
    for tl in net.findall("tlLogic"):
        key = tl.get("id")
        plan = signals[key]
        controlled = [e for e in actual if e.get("tl") == key]
        order = sorted(controlled, key=lambda e: int(e.get("linkIndex")))
        require(
            [int(e.get("linkIndex")) for e in order] == list(range(len(order)))
            and set(map(link, order)) == set(plan["links"]),
            "受控连接或灯序不匹配",
        )
        mapping[key] = list(map(link, order))
        tl[:] = []
        for phase in plan["phases"]:
            moves = [plan["links"][link(e)] in phase["moves"] for e in order]
            require(any(moves), "相位没有受控连接")
            for period, color in [("green", "G"), ("yellow", "y"), ("red", "r")]:
                seconds = phase[period]
                require(
                    type(seconds) is int
                    and (1 if period == "green" else 0) <= seconds <= 999,
                    "无效相位秒数",
                )
                if seconds:
                    ET.SubElement(
                        tl,
                        "phase",
                        duration=str(seconds),
                        state="".join(color if m else "r" for m in moves),
                    )
        cycle = sum(int(p.get("duration")) for p in tl)
        offset = plan.get("offset", 0)
        require(
            type(offset) in (int, float)
            and 0 <= offset < cycle and round(offset, 3) == offset,
            "无效相位差",
        )
        tl.set("offset", str(offset))
    return mapping


def check_lights(net, additions):
    sizes = {}
    for c in net.findall("connection"):
        if "tl" in c.attrib:
            k, i = c.get("tl"), int(c.get("linkIndex"))
            require(i >= 0, "无效受控连接")
            sizes[k] = max(sizes.get(k, 0), i + 1)
    lights = [l for root in [net, *additions] for l in root.findall("tlLogic")]
    require(set(sizes) == {l.get("id") for l in lights}, "信号灯与受控连接不匹配")
    for l in lights:
        phases = l.findall("phase")
        require(phases, "没有配时相位")
        for p in phases:
            state = p.get("state", "")
            require(
                len(state) == sizes[l.get("id")]
                and re.fullmatch("[rRyYgGsuoO]+", state)
                and 0 < float(p.get("duration", "0")) < math.inf,
                "灯色、灯序长度或时长无效",
            )


def digest(data):
    return hashlib.sha256(data).hexdigest()


def run(payload, work, cancel):
    inputs = files(payload)
    job = json.loads(inputs["run.json"])
    seed, step, warm, span, clear = [
        job[k] for k in ("seed", "step", "warm", "span", "clear")
    ]
    end = warm + span + clear
    require(
        all(type(x) is int and x >= 0 for x in (warm, span, clear, seed))
        and seed < 2**31
        and span > 0
        and end <= 86400
        and step in (0.1, 0.2, 0.5, 1)
        and end / step <= 100000,
        "无效基准区间、种子或步长",
    )
    record = dict(
        settings=job,
        windows=[[0, warm], [warm, warm + span], [warm + span, end]],
        commands=[],
        versions={},
        inputSHA256={k: digest(v) for k, v in inputs.items()},
    )
    log = work / "run.log"

    def execute(tool, args):
        exe = shutil.which(tool)
        require(exe, "未找到 " + tool + "，请将 SUMO 的 bin 加入 PATH")

        def call(params):
            require(not cancel.is_set(), "已取消运行")
            command = [tool, *params]
            info = {"argv": command}
            record["commands"].append(info)
            start = time.monotonic()
            with log.open("ab") as out:
                offset = out.tell()
                proc = subprocess.Popen(
                    [str(Path(exe).resolve()), *params],
                    cwd=work,
                    stdin=subprocess.DEVNULL,
                    stdout=out,
                    stderr=subprocess.STDOUT,
                )
                try:
                    while proc.poll() is None:
                        require(not cancel.wait(0.05), "已取消运行")
                        require(
                            time.monotonic() - start < 120
                            and log.stat().st_size < 8 * 1024**2
                            and sum(p.stat().st_size for p in work.iterdir())
                            < 128 * 1024**2,
                            "进程超时或输出超限",
                        )
                finally:
                    if proc.poll() is None:
                        proc.kill()
                    info["exit"] = proc.wait()
            output = log.read_bytes()[offset:].decode("utf-8", errors="replace")
            require(
                proc.returncode == 0 and "Error:" not in output,
                tool + " 失败\n" + output[-1200:],
            )
            return output

        record["versions"][tool] = call(["--version"]).splitlines()[0]
        call(args)

    try:
        if job["mode"] == "canvas":
            for path, tag in [
                ("n.nod.xml", "nodes"),
                ("e.edg.xml", "edges"),
                ("c.con.xml", "connections"),
                ("routes0.xml", "routes"),
            ]:
                save_xml(xml(inputs[path], tag), work / path)
            execute(
                "netconvert",
                [
                    "-n",
                    "n.nod.xml",
                    "-e",
                    "e.edg.xml",
                    "-x",
                    "c.con.xml",
                    "--no-turnarounds",
                    "--offset.disable-normalization",
                    "--xml-validation",
                    "never",
                    "-o",
                    "road.net.xml",
                ],
            )
            net = ET.parse(work / "road.net.xml").getroot()
            record["linkIndex"] = apply_signals(
                net, xml(inputs["c.con.xml"], "connections"), job["signals"]
            )
            count, additions = 1, []
        else:
            require(job["mode"] == "import", "未知任务")
            source = files(inputs["source.zip"])
            record["sourceSHA256"] = {k: digest(v) for k, v in source.items()}
            net, count, additions = import_inputs(source, job["entry"], work)
        check_lights(net, additions)
        save_xml(net, work / "road.net.xml")
        cfg = ET.Element("configuration")
        group = ET.SubElement(cfg, "input")
        ET.SubElement(group, "net-file", value="road.net.xml")
        ET.SubElement(
            group, "route-files", value=",".join(f"routes{i}.xml" for i in range(count))
        )
        if additions:
            ET.SubElement(
                group,
                "additional-files",
                value=",".join(f"extra{i}.xml" for i in range(len(additions))),
            )
        t = ET.SubElement(cfg, "time")
        for key, value in [("begin", 0), ("end", end), ("step-length", step)]:
            ET.SubElement(t, key, value=str(value))
        ET.SubElement(ET.SubElement(cfg, "random_number"), "seed", value=str(seed))
        save_xml(cfg, work / "scenario.sumocfg")
        record["runtimeSHA256"] = {
            p.name: digest(p.read_bytes())
            for p in work.iterdir()
            if p.suffix in (".xml", ".sumocfg")
        }
        record["outputs"] = ["summary.xml", "trips.xml", "stats.xml", "run.log"]
        capture = []
        if job.get("replay", True):
            capture = [
                "--fcd-output",
                "fcd.xml",
                "--fcd-output.attributes",
                "id,x,y,speed,angle,lane",
            ]
            record["outputs"].append("fcd.xml")
            if any("tl" in c.attrib for c in net.findall("connection")):
                # Keep the recorder out of the reusable scenario and input allowlist.
                recorder = ET.Element("additional")
                ET.SubElement(
                    recorder, "timedEvent", type="SaveTLSStates", dest="tls.xml"
                )
                save_xml(recorder, work / "capture.add.xml")
                extra = [f"extra{i}.xml" for i in range(len(additions))]
                capture.extend(
                    ["--additional-files", ",".join([*extra, "capture.add.xml"])]
                )
                record["outputs"].extend(["capture.add.xml", "tls.xml"])
        execute(
            "sumo",
            [
                "-c",
                "scenario.sumocfg",
                "--no-step-log",
                "--xml-validation",
                "never",
                "--route-steps",
                "0",
                "--summary-output",
                "summary.xml",
                "--tripinfo-output",
                "trips.xml",
                "--statistic-output",
                "stats.xml",
                *capture,
            ],
        )
        require(not cancel.is_set(), "已取消运行")
        stats = ET.parse(work / "stats.xml")
        vehicles = stats.find("vehicles")
        last = ET.parse(work / "summary.xml").findall("step")[-1]
        trips = ET.parse(work / "trips.xml").findall("tripinfo")
        inserted, arrived = int(vehicles.get("inserted")), int(last.get("arrived"))
        require(
            inserted > 0 and 0 < arrived <= inserted and len(trips) == arrived,
            "无有效发车、到达或输出计数不符",
        )
        require(abs(float(last.get("time")) + step - end) < 0.001, "未运行至设定终点")
        record["counts"] = dict(
            inserted=inserted,
            arrived=arrived,
            waiting=int(vehicles.get("waiting")),
            unfinished=inserted - arrived,
            teleports=int(stats.find("teleports").get("total")),
            evaluatedArrivals=sum(
                warm <= float(v.get("arrival")) < warm + span for v in trips
            ),
        )
        if capture:
            (work / "run.json").write_bytes(inputs["run.json"])
            record["outputs"].append("run.json")
            record["replay"] = dict(
                version=1,
                interval=step,
                frames=round(end / step),
                sha256={
                    name: digest((work / name).read_bytes())
                    for name in ("fcd.xml", "tls.xml")
                    if name in record["outputs"]
                },
            )
        record["success"] = True
        return record
    except BaseException as e:
        record.update(success=False, error=str(e) or "运行中断")
        raise
    finally:
        (work / "record.json").write_text(
            json.dumps(record, ensure_ascii=False, indent=2), encoding="utf8"
        )


class Local(BaseHTTPRequestHandler):
    jobs = {}
    lock = threading.Lock()

    def reply(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != "/" or self.headers.get("Host") != self.server.host:
            self.send_error(404)
            return
        self.reply(
            Path(__file__)
            .with_name("ViaFlow.html")
            .read_bytes()
            .replace(b"<head>", b'<head><meta name="viaflow-local" content="0.8">', 1),
            "text/html; charset=utf-8",
        )

    def do_POST(self):
        match = re.fullmatch(r"/(run|cancel)/([a-f0-9-]{36})", self.path)
        if (
            not match
            or self.headers.get("Host") != self.server.host
            or self.headers.get("Origin") != "http://" + self.server.host
            or self.headers.get("X-ViaFlow") != "0.8"
        ):
            self.send_error(403)
            return
        action, token = match.groups()
        with self.lock:
            if action == "cancel":
                if token in self.jobs:
                    self.jobs[token].set()
                self.reply(b"", "text/plain")
                return
            if self.jobs:
                self.send_error(409)
                return
            flag = self.jobs[token] = threading.Event()
        try:
            size = int(self.headers.get("Content-Length", 0))
            require(0 < size <= LIMIT, "任务包超过 24 MiB")
            self.connection.settimeout(15)
            payload = self.rfile.read(size)
            with tempfile.TemporaryDirectory(prefix="viaflow-") as folder:
                work = Path(folder)
                run(payload, work, flag)
                data = io.BytesIO()
                with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as z:
                    for p in work.iterdir():
                        z.write(p, p.name)
                require(len(data.getvalue()) <= LIMIT, "输出过大，请使用命令行运行")
                self.reply(data.getvalue(), "application/zip")
        except Exception as e:
            self.reply(str(e).encode(), "text/plain; charset=utf-8", 400)
        finally:
            with self.lock:
                self.jobs.pop(token, None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", nargs="?", type=Path)
    parser.add_argument("--port", type=int, default=8766)
    args = parser.parse_args()
    if args.job:
        work = Path(
            tempfile.mkdtemp(prefix="viaflow-run-", dir=args.job.resolve().parent)
        )
        print(work, flush=True)
        require(args.job.stat().st_size <= LIMIT, "任务包超过 24 MiB")
        print(run(args.job.read_bytes(), work, threading.Event())["counts"])
    else:
        require(
            Path(__file__).with_name("ViaFlow.html").is_file(),
            "请把 ViaFlow.html 放在脚本旁边",
        )
        with ThreadingHTTPServer(("127.0.0.1", args.port), Local) as server:
            server.daemon_threads = False
            server.host = f"127.0.0.1:{server.server_port}"
            print("http://" + server.host + "/", flush=True)
            try:
                server.serve_forever()
            finally:
                with Local.lock:
                    for flag in Local.jobs.values():
                        flag.set()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
    except Exception as exc:
        raise SystemExit(str(exc) or "运行失败")
