#!/usr/bin/env python3
"""Симулятор приставки X96 Max+: установка терминала с одной карты и запуск после неё.

Виртуальная машина с показателями приставки — четыре ядра Cortex-A55, 3,8 ГБ памяти,
карта microSD и встроенная память 32 ГБ с ограничением скорости — проходит тот же путь,
что настоящая плата:

  1. загрузка с карты, которую подготовил deploy/device/card/make-card.sh;
  2. подбор файла описания платы (с «чужим» файлом у симулятора нет сети — как на плате);
  3. установка программы терминала, настройки, закрытие входа по паролю;
  4. перенос системы во встроенную память, где до этого лежал «Android»;
  5. холодный запуск без карты: сколько секунд до QR-кода на экране;
  6. осмотры на эмуляторах приборов, гибель программы, перезагрузка, замеры.

Чем симулятор НЕ является. Это не модель чипа Amlogic: загрузчик приставки, ядро сборки
Armbian и программа переноса armbian-install заменены — их роль играют сам стенд,
ядро Ubuntu и заглушка из папки standin. Система внутри — официальная Ubuntu 24.04 для
ARM (на ней же основана сборка Armbian), переразмеченная так же, как образ для приставки:
раздел BOOT с uEnv.txt и раздел ROOTFS. Скорость процессора — эмуляция команд ARM на
обычном компьютере; насколько она отличается от настоящего чипа, показывает замер в отчёте.

Запуск (нужны root, qemu-system-aarch64, mtools; образ Ubuntu скачать заранее):

    sudo .venv/bin/python tools/boxsim/boxsim.py \\
         --cloud-image noble-server-cloudimg-arm64.img --work /var/tmp/boxsim --out report.json
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import re
import shutil
import socket
import sqlite3
import struct
import subprocess
import sys
import threading
import time
import zlib
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, NamedTuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import httpx  # noqa: E402
import reliability as rel  # noqa: E402 — стенд надёжности: сервер, «телефон», «медработник»

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
MAKE_CARD = ROOT / "deploy" / "device" / "card" / "make-card.sh"
SETUP_SH = ROOT / "deploy" / "device" / "card" / "setup.sh"
MIB = 1024 * 1024

# Показатели приставки. Скорости накопителей — осторожные оценки для недорогой карты
# класса A1 и встроенной памяти eMMC; на настоящей плате их нужно измерить.
BOX: dict[str, Any] = {
    "model": "X96 Max+ (Amlogic S905X3, 4/32 ГБ)",
    "cpu": "cortex-a55",
    "cores": 4,
    "ram_mb": 3800,
    "emmc_bytes": 31_268_536_320,
    "card": {"read_mb_s": 20, "write_mb_s": 10, "read_iops": 1500, "write_iops": 500},
    "emmc": {"read_mb_s": 100, "write_mb_s": 30, "read_iops": 3000, "write_iops": 1000},
}

X96_DTBS = [
    "meson-sm1-x96-max-plus.dtb",
    "meson-sm1-x96-max-plus-100m.dtb",
    "meson-sm1-x96-max-plus-oc.dtb",
    "meson-sm1-x96-max-plus-ip1001m.dtb",
    "meson-sm1-x96-max-plus-a100.dtb",
    "meson-sm1-x96-max-plus-2101.dtb",
    "meson-sm1-x96-max-plus-q1.dtb",
    "meson-sm1-x96-max-plus-q2.dtb",
]

UENV = (
    "LINUX=/zImage\n"
    "INITRD=/uInitrd\n"
    "FDT=/dtb/amlogic/meson-sm1-x96-max-plus-100m.dtb\n"
    "APPEND=root=LABEL=ROOTFS console=ttyAML0,115200n8 console=tty0 no_console_suspend consoleblank=0 "
    "fsck.fix=yes fsck.repair=yes net.ifnames=0 max_loop=128 video=HDMI-A-1:1920x1080@60e plymouth.enable=0\n"
)

# Службы образа Ubuntu, которых в сборке Armbian нет: без них симулятор ближе к приставке.
MASKED = [
    "snapd.service",
    "snapd.socket",
    "snapd.seeded.service",
    "snapd.apparmor.service",
    "snapd.autoimport.service",
    "snapd.core-fixup.service",
    "snapd.recovery-chooser-trigger.service",
    "snapd.system-shutdown.service",
    "snapd.snap-repair.timer",
    "snap.lxd.activate.service",
    "apt-daily.timer",
    "apt-daily-upgrade.timer",
    "unattended-upgrades.service",
    "motd-news.timer",
    "pollinate.service",
    "ua-timer.timer",
    "ua-reboot-cmds.service",
    "ubuntu-advantage.service",
    "update-notifier-download.timer",
    "update-notifier-motd.timer",
    "man-db.timer",
    "e2scrub_all.timer",
    "multipathd.service",
    "multipathd.socket",
    "lxd-agent.service",
    "open-vm-tools.service",
    "open-iscsi.service",
    "iscsid.socket",
    "secureboot-db.service",
    "grub-common.service",
    "grub-initrd-fallback.service",
]


class SimError(RuntimeError):
    pass


def log(message: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {message}", flush=True)


def sh(*cmd: str | Path, check: bool = True, capture: bool = False, env: dict[str, str] | None = None) -> str:
    done = subprocess.run(  # noqa: S603
        [str(c) for c in cmd],
        check=False,
        text=True,
        capture_output=capture,
        env={**os.environ, **(env or {})},
    )
    if check and done.returncode:
        raise SimError(f"команда не удалась ({done.returncode}): {' '.join(str(c) for c in cmd)}\n{done.stderr or ''}")
    return done.stdout or ""


# --------------------------------------------------------------------------
# Образы: «Armbian для приставки» из Ubuntu, карта, встроенная память
# --------------------------------------------------------------------------


class Loop:
    """Разделы файла образа, подключённые как устройства.

    Каждый раздел подключается отдельно, по смещению: так не нужны узлы /dev/loopNpM,
    которых в контейнерах обычно нет.
    """

    def __init__(self, image: Path) -> None:
        self.image = image
        self.devs: dict[int, str] = {}
        self.mounts: list[Path] = []

    def __enter__(self) -> Loop:
        return self

    def part(self, number: int) -> str:
        if number not in self.devs:
            geometry = partitions(self.image)[number]
            self.devs[number] = sh(
                "losetup", "-f", "--show", "-o", str(geometry["start"]), "--sizelimit", str(geometry["size"]), self.image,
                capture=True,
            ).strip()  # fmt: skip
        return self.devs[number]

    def mount(self, number: int, where: Path, options: str = "") -> Path:
        where.mkdir(parents=True, exist_ok=True)
        sh("mount", *(["-o", options] if options else []), self.part(number), where)
        self.mounts.append(where)
        return where

    def __exit__(self, *exc: object) -> None:
        for where in reversed(self.mounts):
            sh("umount", where, check=False)
        for dev in self.devs.values():
            sh("losetup", "-d", dev, check=False)


def partitions(image: Path) -> dict[int, dict[str, int]]:
    """Разделы образа: номер → начало и размер в байтах."""
    table = json.loads(sh("sfdisk", "-J", image, capture=True))["partitiontable"]
    found = {}
    for part in table.get("partitions", []):
        number = int(re.search(r"(\d+)$", part["node"]).group(1))  # type: ignore[union-attr]
        found[number] = {"start": part["start"] * 512, "size": part["size"] * 512}
    return found


def fat_read(image: Path, name: str, dest: Path | None = None) -> bytes:
    """Файл с первого раздела образа (FAT) — так его читает загрузчик приставки."""
    target = f"{image}@@{partitions(image)[1]['start']}"
    env = {**os.environ, "MTOOLS_SKIP_CHECK": "1"}
    if dest is not None:
        subprocess.run(["mcopy", "-n", "-o", "-i", target, f"::{name}", str(dest)], check=True, env=env)  # noqa: S603, S607
        return b""
    done = subprocess.run(["mtype", "-i", target, f"::{name}"], check=False, capture_output=True, env=env)  # noqa: S603, S607
    return done.stdout if done.returncode == 0 else b""


BUILD_IMAGE_SH = r"""#!/bin/bash
# Выполняется внутри виртуальной машины с Ubuntu: переносит её систему на второй диск
# с разметкой образа Armbian для приставки и приводит к тому, что в таком образе есть.
set -euxo pipefail
T=/dev/disk/by-id/virtio-TARGET
command -v mkfs.vfat >/dev/null || { apt-get update && apt-get install -y dosfstools; }
sfdisk "$T" <<'PARTS'
label: dos
start=68MiB, size=512MiB, type=c
start=580MiB, size=3000MiB, type=83
PARTS
partprobe "$T" || true
udevadm settle
mkfs.vfat -F 32 -n BOOT "$T-part1"
mkfs.ext4 -q -F -L ROOTFS "$T-part2"
R=/mnt/root B=/mnt/boot
mkdir -p $R $B
mount "$T-part2" $R
mount "$T-part1" $B
cp -ax / $R

# Первый раздел: ядро, стартовый образ, uEnv.txt и файлы описания платы (заглушки).
cp "$(ls /boot/vmlinuz-* | sort -V | tail -n1)" $B/zImage
cp "$(ls /boot/initrd.img-* | sort -V | tail -n1)" $B/uInitrd
cat >$B/uEnv.txt <<'UENV'
@UENV@UENV
mkdir -p $B/dtb/amlogic
for name in @DTBS@; do
    echo "заглушка симулятора: настоящего описания платы здесь нет" >$B/dtb/amlogic/$name
done
echo "заглушка симулятора" >$B/u-boot-x96maxplus.bin

# Система: как в образе для приставки.
rm -rf $R/opt/standin
install -m 0755 /opt/standin/armbian-install $R/usr/sbin/armbian-install
install -m 0644 /opt/standin/model_database.conf $R/etc/model_database.conf
cat >$R/etc/fstab <<'FSTAB'
LABEL=ROOTFS  /      ext4  defaults,noatime,errors=remount-ro  0 1
LABEL=BOOT    /boot  vfat  defaults  0 2
FSTAB
echo armbian >$R/etc/hostname
sed -i 's/^127.0.1.1.*/127.0.1.1 armbian/' $R/etc/hosts
grep -q '^127.0.1.1' $R/etc/hosts || echo '127.0.1.1 armbian' >>$R/etc/hosts
echo "симулятор: настройка при первом запуске отключена" >$R/etc/cloud/cloud-init.disabled
rm -f $R/etc/netplan/*.yaml
cat >$R/etc/netplan/01-standin.yaml <<'NET'
network:
  version: 2
  ethernets:
    wired:
      match:
        name: "e*"
      dhcp4: true
      optional: true
NET
chmod 600 $R/etc/netplan/01-standin.yaml
# Общеизвестный пароль root и вход по паролю — как в образе для приставки: установка обязана это закрыть.
echo 'root:1234' | chpasswd -R $R
rm -f $R/etc/ssh/sshd_config.d/*.conf
printf 'PermitRootLogin yes\nPasswordAuthentication yes\n' >$R/etc/ssh/sshd_config.d/50-standin.conf
rm -rf $R/root/.ssh $R/home/ubuntu/.ssh
touch $R/root/.not_logged_in_yet
: >$R/etc/machine-id
# Ядро в симуляторе не обновляется: первый раздел — FAT, как на карте для приставки.
sed -i 's/^update_initramfs=.*/update_initramfs=no/' $R/etc/initramfs-tools/update-initramfs.conf
cat >$R/etc/ophub-release <<REL
PLATFORM='amlogic'
SOC='s905x3'
FAMILY='meson-sm1'
BOARD='s905x3'
FDTFILE='meson-sm1-x96-max-plus-100m.dtb'
KERNEL_VERSION='$(uname -r)'
SIMULATOR='yes'
REL
# Службы образа Ubuntu, которых в сборке Armbian нет.
for unit in @MASKED@; do
    ln -sf /dev/null $R/etc/systemd/system/$unit
done
rm -rf $R/var/lib/cloud/instances $R/var/lib/cloud/instance $R/var/log/journal/* $R/var/log/cloud-init*
sync
umount $B $R
echo BOXSIM-IMAGE-READY
"""


def build_base(cloud_image: Path, work: Path) -> Path:
    """Образ с разметкой сборки Armbian для приставки, а внутри — Ubuntu 24.04 для ARM.

    Собирает его сама Ubuntu: виртуальная машина с официальным образом переносит свою систему
    на второй диск. На компьютере, где идёт стенд, содержимое чужого образа не распаковывается.
    """
    base = work / "armbian-like.img"
    if base.exists():
        return base
    log("Образ системы: Ubuntu 24.04 для ARM сама переносит себя на диск с разметкой образа для приставки")
    overlay, target, seed = work / "builder.qcow2", work / "armbian-like.tmp", work / "builder-seed.img"
    for path in (overlay, target, seed):
        path.unlink(missing_ok=True)
    sh("qemu-img", "create", "-q", "-f", "qcow2", "-F", "qcow2", "-b", cloud_image.resolve(), overlay)
    with open(target, "wb") as out:
        out.truncate((68 + 512 + 3000 + 1) * MIB)
    script = (
        BUILD_IMAGE_SH.replace("@UENV@", UENV)
        .replace("@DTBS@", " ".join(X96_DTBS))
        .replace("@MASKED@", " ".join(MASKED))
    )

    def b64(data: bytes) -> str:
        return base64.b64encode(data).decode()

    files = {
        "/opt/standin/build-image.sh": script.encode(),
        "/opt/standin/armbian-install": (HERE / "standin/armbian-install").read_bytes(),
        "/opt/standin/model_database.conf": (HERE / "standin/model_database.conf").read_bytes(),
    }
    user_data = "#cloud-config\nwrite_files:\n" + "".join(
        f"  - path: {path}\n    permissions: '0755'\n    encoding: b64\n    content: {b64(data)}\n"
        for path, data in files.items()
    )
    user_data += 'runcmd:\n  - [bash, -c, "bash /opt/standin/build-image.sh >/dev/ttyAMA0 2>&1; sync; poweroff"]\n'
    (work / "builder-user-data").write_text(user_data)
    (work / "builder-meta-data").write_text("instance-id: boxsim-builder\nlocal-hostname: builder\n")
    sh("cloud-localds", seed, work / "builder-user-data", work / "builder-meta-data")
    serial = work / "serial-builder.log"
    serial.unlink(missing_ok=True)
    cmd = [
        "qemu-system-aarch64",
        "-machine", "virt,gic-version=3",
        "-accel", "tcg,thread=multi,tb-size=1024",
        "-cpu", BOX["cpu"], "-smp", str(BOX["cores"]), "-m", str(BOX["ram_mb"]),
        "-bios", "/usr/share/qemu-efi-aarch64/QEMU_EFI.fd",
        "-display", "none", "-serial", f"file:{serial}", "-no-reboot",
        "-device", "virtio-rng-pci",
        "-drive", f"if=none,id=sys,file={overlay},format=qcow2,cache=unsafe",
        "-device", "virtio-blk-pci,drive=sys,serial=SYSTEM,bootindex=0",
        "-drive", f"if=none,id=target,file={target},format=raw,cache=unsafe",
        "-device", "virtio-blk-pci,drive=target,serial=TARGET",
        "-drive", f"if=none,id=seed,file={seed},format=raw,readonly=on",
        "-device", "virtio-blk-pci,drive=seed,serial=SEED",
        "-netdev", "user,id=n0", "-device", "virtio-net-pci,netdev=n0,romfile=",
    ]  # fmt: skip
    began = time.monotonic()
    try:
        with open(work / "qemu-builder.log", "wb") as qemu_log:
            subprocess.run(cmd, check=True, timeout=3600, stdout=qemu_log, stderr=subprocess.STDOUT)  # noqa: S603
    except subprocess.TimeoutExpired:
        raise SimError(f"сборка образа не завершилась за час, см. {serial}") from None
    if "BOXSIM-IMAGE-READY" not in serial.read_text(errors="replace"):
        raise SimError(f"сборка образа не дошла до конца, см. {serial}")
    log(f"  образ собран за {time.monotonic() - began:.0f} с")
    for path in (overlay, seed):
        path.unlink()
    target.rename(base)
    return base


def build_emmc(work: Path) -> Path:
    """Встроенная память приставки с «Android»: раздел с заметным файлом, чтобы увидеть, что он стёрт."""
    emmc = work / "emmc.img"
    emmc.unlink(missing_ok=True)
    with open(emmc, "wb") as out:
        out.truncate(BOX["emmc_bytes"])
    subprocess.run(  # noqa: S603
        ["sfdisk", "--no-reread", str(emmc)],  # noqa: S607
        input="label: dos\nstart=8MiB, size=2048MiB, type=83\n",
        text=True,
        check=True,
        capture_output=True,
    )
    with Loop(emmc) as disk:
        sh("mkfs.ext4", "-q", "-F", "-L", "ANDROID", disk.part(1))
        where = disk.mount(1, work / "mnt/android")
        (where / "android.txt").write_text("Здесь был Android приставки (условно).\n")
    return emmc


def disk_labels(image: Path) -> list[str]:
    """Метки разделов образа: по ним видно, что на диске — «Android» или система терминала."""
    labels = []
    with Loop(image) as disk:
        for number in sorted(partitions(image)):
            label = sh("blkid", "-o", "value", "-s", "LABEL", disk.part(number), capture=True, check=False).strip()
            labels.append(label or "без метки")
    return labels


def make_card(base: Path, work: Path, conf: str) -> Path:
    card = work / "card.img"
    card.unlink(missing_ok=True)
    conf_file = work / "card.conf"
    conf_file.write_text(conf)
    log("Карта: make-card.sh вписывает в образ программу, настройки и службу установки")
    out = sh("bash", MAKE_CARD, "--image", base, "--conf", conf_file, "--out", card, capture=True)
    (work / "make-card.log").write_text(out)
    return card


def refresh_card(card: Path, work: Path, server_url: str) -> None:
    """Та же карта перед повторным включением — как если бы её поправили на компьютере.

    На карту кладутся текущие setup.sh и заглушка программы переноса (так проверяется
    исправление после сбоя), в card.conf — адрес сервера стенда: он запущен заново на
    другом порту. Программа, её пакеты и всё, что установка уже сделала, остаются как были.
    """
    target = f"{card}@@{partitions(card)[1]['start']}"
    env = {**os.environ, "MTOOLS_SKIP_CHECK": "1"}
    conf = fat_read(card, "medosmotr/card.conf").decode()
    conf_file = work / "card.conf"
    conf_file.write_text(re.sub(r"(?m)^SERVER_URL=.*$", f"SERVER_URL={server_url}", conf))
    for source, name in ((SETUP_SH, "setup.sh"), (conf_file, "card.conf")):
        subprocess.run(["mcopy", "-o", "-i", target, str(source), f"::medosmotr/{name}"], check=True, env=env)  # noqa: S603, S607
    with Loop(card) as loop:
        root = loop.mount(2, work / "mnt" / "card-root")
        shutil.copyfile(HERE / "standin/armbian-install", root / "usr/sbin/armbian-install")
        (root / "usr/sbin/armbian-install").chmod(0o755)
        sh("sync")


# --------------------------------------------------------------------------
# Виртуальная машина
# --------------------------------------------------------------------------


class Qmp:
    """Управление QEMU: события (выключение, перезагрузка) и снимок экрана."""

    def __init__(self, path: Path) -> None:
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        deadline = time.monotonic() + 30
        while True:
            try:
                self.sock.connect(str(path))
                break
            except OSError:
                if time.monotonic() > deadline:
                    raise
                time.sleep(0.1)
        self.file = self.sock.makefile("rw")
        self.events: list[dict[str, Any]] = []
        self.replies: list[dict[str, Any]] = []
        self.lock = threading.Condition()
        threading.Thread(target=self._read, daemon=True).start()
        self.command("qmp_capabilities")

    def _read(self) -> None:
        try:
            for line in self.file:
                message = json.loads(line)
                with self.lock:
                    (self.events if "event" in message else self.replies).append(message)
                    self.lock.notify_all()
        except (OSError, ValueError):
            pass

    def command(self, name: str, **arguments: Any) -> dict[str, Any]:
        with self.lock:
            seen = len(self.replies)
            self.file.write(json.dumps({"execute": name, "arguments": arguments}) + "\n")
            self.file.flush()
            # Первое сообщение после подключения — приветствие, его тоже пропускаем.
            self.lock.wait_for(lambda: any("return" in r or "error" in r for r in self.replies[seen:]), timeout=30)
            for reply in self.replies[seen:]:
                if "return" in reply or "error" in reply:
                    return reply
        return {}

    def shutdown_reason(self) -> str:
        with self.lock:
            for event in self.events:
                if event.get("event") == "SHUTDOWN":
                    return event.get("data", {}).get("reason", "")
        return ""


class Vm:
    def __init__(self, work: Path, card: Path | None, emmc: Path, ssh_port: int, nic: bool, name: str) -> None:
        self.work, self.card, self.emmc, self.ssh_port, self.nic, self.name = work, card, emmc, ssh_port, nic, name
        self.proc: subprocess.Popen[bytes] | None = None
        self.qmp: Qmp | None = None
        self.tunnel_proc: subprocess.Popen[bytes] | None = None
        self.started = 0.0
        self.errors_before = 0
        self.control = work / f"ssh-{name}.sock"
        self.fdt = ""

    def start(self) -> None:
        # Роль загрузчика приставки: карта, если вставлена, главнее встроенной памяти; с первого
        # раздела читаются uEnv.txt, ядро и стартовый образ.
        boot_disk = self.card or self.emmc
        uenv = dict(line.split("=", 1) for line in fat_read(boot_disk, "uEnv.txt").decode().splitlines() if "=" in line)
        if "APPEND" not in uenv:
            raise SimError(f"на первом разделе {boot_disk.name} нет uEnv.txt — загружаться не с чего")
        self.fdt = uenv["FDT"].rsplit("/", 1)[-1]
        kernel, initrd = self.work / "boot-zImage", self.work / "boot-uInitrd"
        fat_read(boot_disk, uenv["LINUX"].lstrip("/"), kernel)
        fat_read(boot_disk, uenv["INITRD"].lstrip("/"), initrd)
        append = re.sub(r"console=ttyAML0\S*", "console=ttyAMA0", uenv["APPEND"])
        # У приставки нет часов с батарейкой — не должно быть их и у машины симулятора.
        append += " modprobe.blacklist=rtc_pl031"
        # Под эмуляцией устройства появляются в системе медленнее, чем на плате: обычных 90 секунд
        # ожидания раздела /boot может не хватить, и запуск остановился бы в аварийном режиме.
        append += " systemd.default_device_timeout_sec=600"
        qmp_path = self.work / f"qmp-{self.name}.sock"
        qmp_path.unlink(missing_ok=True)
        cmd = [
            "qemu-system-aarch64",
            "-machine", "virt,gic-version=3",
            "-accel", "tcg,thread=multi,tb-size=1024",
            "-cpu", BOX["cpu"],
            "-smp", str(BOX["cores"]),
            "-m", str(BOX["ram_mb"]),
            "-kernel", str(kernel),
            "-initrd", str(initrd),
            "-append", append,
            "-display", "none",
            "-serial", f"file:{self.work / f'serial-{self.name}.log'}",
            "-qmp", f"unix:{qmp_path},server=on,wait=off",
            "-no-reboot",
            "-device", "virtio-gpu-pci",
            "-device", "virtio-rng-pci",
            "-device", "qemu-xhci",
            "-device", "usb-kbd",
        ]  # fmt: skip
        for label, image in (("card", self.card), ("emmc", self.emmc)):
            if image is None:
                continue
            limits = BOX[label]
            cmd += [
                "-drive",
                f"if=none,id={label},file={image},format=raw,cache=unsafe,discard=unmap,"
                f"throttling.bps-read={limits['read_mb_s'] * MIB},throttling.bps-write={limits['write_mb_s'] * MIB},"
                f"throttling.iops-read={limits['read_iops']},throttling.iops-write={limits['write_iops']}",
                "-device", f"virtio-blk-pci,drive={label},serial={label.upper()}",
            ]  # fmt: skip
        if self.nic:
            cmd += [
                "-netdev", f"user,id=n0,hostfwd=tcp:127.0.0.1:{self.ssh_port}-:22",
                "-device", "virtio-net-pci,netdev=n0,mac=52:54:00:96:0a:01,romfile=",
            ]  # fmt: skip
        else:
            cmd += ["-nic", "none"]
        self.started = time.monotonic()
        self.errors_before = len(self.setup_errors())
        self.control.unlink(missing_ok=True)
        self.proc = subprocess.Popen(  # noqa: S603
            cmd,
            stdout=open(self.work / f"qemu-{self.name}.log", "ab"),
            stderr=subprocess.STDOUT,  # noqa: SIM115
        )
        self.qmp = Qmp(qmp_path)

    def wait(self, timeout: float) -> str:
        """Дождаться, пока машина выключится или уйдёт в перезагрузку. Возвращает причину.

        Если установка на карте записала в журнал «ОШИБКА», ждать нечего: она оставляет
        приставку включённой, чтобы человек прочитал сообщение на экране.
        """
        assert self.proc is not None and self.qmp is not None
        deadline = time.monotonic() + timeout
        while True:
            try:
                self.proc.wait(timeout=30)
                return self.qmp.shutdown_reason()
            except subprocess.TimeoutExpired:
                pass
            if self.card is not None:
                # Строки об ошибках прошлых включений остаются в журнале карты — они не в счёт.
                failed = self.setup_errors()[self.errors_before :]
                if failed:
                    time.sleep(20)  # сообщение об ошибке успевает попасть на снимок экрана
                    self.kill()
                    return "setup-error: " + failed[-1].split(" ОШИБКА: ", 1)[1]
            if time.monotonic() > deadline:
                self.kill()
                raise SimError(f"машина «{self.name}» не завершилась за {timeout:.0f} с, см. serial-{self.name}.log")

    def setup_errors(self) -> list[str]:
        if self.card is None:
            return []
        text = fat_read(self.card, "medosmotr/setup.log").decode(errors="replace")
        return [line for line in text.splitlines() if " ОШИБКА: " in line]

    def uptime(self) -> float:
        return time.monotonic() - self.started

    def look(self, dest: Path) -> Look | None:
        """Снимок экрана приставки и что на нём: доли белого, фона страницы терминала и светлых букв."""
        assert self.qmp is not None
        ppm = dest.with_suffix(".ppm")
        reply = self.qmp.command("screendump", filename=str(ppm))
        if "error" in reply or not ppm.exists():
            return None
        look = ppm_to_png(ppm, dest)
        ppm.unlink()
        return look

    def screenshot(self, dest: Path) -> float | None:
        """Снимок экрана приставки. Возвращает долю белых точек (страница с QR-кодом — светлая)."""
        look = self.look(dest)
        return None if look is None else look.white

    def kill_tunnel(self) -> None:
        if self.tunnel_proc is not None:
            self.tunnel_proc.terminate()
            self.tunnel_proc = None

    def kill(self) -> None:
        self.kill_tunnel()
        subprocess.run(  # noqa: S603
            [*self.ssh_base(), "-O", "exit", "root@127.0.0.1"], capture_output=True, timeout=20, check=False
        )
        if self.proc is not None and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait()

    # --- вход по ключу -----------------------------------------------------

    def ssh_base(self, shared: bool = True) -> list[str]:
        # Под эмуляцией одно только установление соединения занимает 15–20 с, поэтому команды
        # идут по одному постоянному соединению: иначе секунды в замерах были бы секундами ssh.
        sharing = (
            ["-o", "ControlMaster=auto", "-o", f"ControlPath={self.control}", "-o", "ControlPersist=900"]
            if shared
            else ["-o", "ControlMaster=no", "-o", "ControlPath=none"]
        )
        return [
            "ssh", "-i", str(self.work / "id"), "-p", str(self.ssh_port),
            "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null", "-o", "LogLevel=ERROR",
            "-o", "ConnectTimeout=8", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", *sharing,
        ]  # fmt: skip

    def ssh(self, command: str, timeout: float = 120, check: bool = True) -> str:
        # Вывод может быть обрезан посреди русской буквы (journalctl, cut) — это не повод ронять прогон.
        done = subprocess.run(  # noqa: S603
            [*self.ssh_base(), "root@127.0.0.1", command],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
        )
        if check and done.returncode:
            raise SimError(f"команда на приставке не удалась ({done.returncode}): {command}\n{done.stderr[-400:]}")
        return done.stdout

    def wait_ssh(self, timeout: float) -> float:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.proc is not None and self.proc.poll() is not None:
                raise SimError(f"машина «{self.name}» выключилась, не дождавшись входа")
            try:
                if self._ssh_ok():
                    return self.uptime()
            except subprocess.TimeoutExpired:
                pass
            time.sleep(1)
        raise SimError(f"вход по ключу на «{self.name}» не открылся за {timeout:.0f} с")

    def _ssh_ok(self) -> bool:
        done = subprocess.run(
            [*self.ssh_base(), "root@127.0.0.1", "true"], capture_output=True, timeout=60, check=False
        )  # noqa: S603
        return done.returncode == 0

    def password_login_refused(self) -> bool:
        """Вход с общеизвестным паролем должен быть закрыт: сервер не предлагает вход по паролю."""
        done = subprocess.run(  # noqa: S603
            [
                "ssh", "-p", str(self.ssh_port), "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null",
                "-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no", "-o", "BatchMode=yes",
                "-o", "ConnectTimeout=8", "root@127.0.0.1", "true",
            ],  # fmt: skip
            capture_output=True, text=True, timeout=30, check=False,
        )  # fmt: skip
        return done.returncode != 0 and "Permission denied" in done.stderr

    def tunnel(self, local_port: int, remote: str) -> subprocess.Popen[bytes]:
        return subprocess.Popen(  # noqa: S603
            [
                *self.ssh_base(shared=False),
                "-N",
                "-L",
                f"127.0.0.1:{local_port}:{remote}",
                "-o",
                "ExitOnForwardFailure=yes",
                "root@127.0.0.1",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


class Look(NamedTuple):
    """Что на снимке экрана — доли точек: чисто белых, цвета фона страницы терминала и светлых (буквы)."""

    white: float
    page: float
    light: float


def ppm_to_png(ppm: Path, png: Path) -> Look:
    data = ppm.read_bytes()
    header = re.match(rb"P6\s+(\d+)\s+(\d+)\s+(\d+)\s", data)
    if not header:
        raise SimError("снимок экрана не в формате PPM")
    width, height = int(header.group(1)), int(header.group(2))
    pixels = data[header.end() :]
    rows = b"".join(b"\x00" + pixels[y * width * 3 : (y + 1) * width * 3] for y in range(height))

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    png.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows, 6))
        + chunk(b"IEND", b"")
    )
    # Каждая седьмая точка. Фон страницы терминала — #0d1f24, буквы на нём — #f2f7f8, белое — поле под QR-кодом.
    size = width * height * 3
    reds, greens, blues = pixels[0:size:21], pixels[1:size:21], pixels[2:size:21]
    count = max(1, len(reds))
    return Look(
        white=sum(1 for value in reds if value >= 250) / count,
        page=sum(1 for r, g, b in zip(reds, greens, blues, strict=True) if r < 30 and 15 < g < 50 and 20 < b < 55)
        / count,
        light=sum(1 for value in reds if value >= 200) / count,
    )


# --------------------------------------------------------------------------
# Фазы
# --------------------------------------------------------------------------


def card_conf(stand: rel.Stand, public_key: str, args: argparse.Namespace) -> str:
    return (
        f"SERVER_URL=http://10.0.2.2:{stand.port}\n"
        f"DEVICE_SERIAL={rel.SERIAL}\n"
        f"DEVICE_KEY={rel.KEY}\n"
        "PROFILE=stand\n"
        f"STAND_SIM_SPEED={args.sim_speed}\n"
        "DTB=auto\n"
        "VIDEO=auto\n"
        "NET_WAIT=30\n"
        "TO_INTERNAL=yes\n"
        "POWEROFF_WHEN_DONE=yes\n"
        f"SSH_AUTHORIZED_KEY={public_key}\n"
        "TIMEZONE=Europe/Moscow\n"
    )


def setup_stages(log_text: str) -> list[dict[str, str]]:
    """Строки журнала установки с отметками времени приставки."""
    stages = []
    for line in log_text.splitlines():
        found = re.match(r"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) (.+)", line)
        if found:
            stages.append({"at": found.group(1), "text": found.group(2)})
    return stages


def seconds_between(stages: list[dict[str, str]], start: str, end: str) -> float | None:
    """Секунды от строки start до строки end. Если шаг начинался несколько раз, берётся
    последнее начало перед концом: повторённый после сбоя шаг считается по удачной попытке."""

    def at(stage: dict[str, str]) -> datetime:
        return datetime.strptime(stage["at"], "%Y-%m-%d %H:%M:%S")

    finish = next((i for i, stage in enumerate(stages) if end in stage["text"]), None)
    if finish is None:
        return None
    begin = next((i for i in range(finish, -1, -1) if start in stages[i]["text"]), None)
    return (at(stages[finish]) - at(stages[begin])).total_seconds() if begin is not None else None


def phase_install(
    args: argparse.Namespace, work: Path, card: Path, emmc: Path, shots: Path, previous: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Загрузки с карты до тех пор, пока установка не выключит приставку сама.

    previous — итог прошлого запуска, если установка в нём оборвалась: приставка включается
    с той же картой ещё раз, загрузки нумеруются дальше, время складывается.
    """
    boots: list[dict[str, Any]] = list(previous["boots"]) if previous else []
    began = time.monotonic() - (previous["wall_s"] if previous else 0)
    first = len(boots) + 1
    for number in range(first, first + 11):
        vm = Vm(work, card, emmc, args.ssh_port, nic=True, name=f"card{number}")
        # Плата «понимает» только свой файл описания: с чужим у неё нет сети по кабелю.
        fdt = dict(line.split("=", 1) for line in fat_read(card, "uEnv.txt").decode().splitlines() if "=" in line)[
            "FDT"
        ].rsplit("/", 1)[-1]
        vm.nic = fdt == args.board_dtb
        log(f"Загрузка с карты №{number}: файл описания платы {fdt}, сеть по кабелю — {'есть' if vm.nic else 'нет'}")
        vm.start()
        if number == first or vm.nic:
            threading.Thread(target=progress_shots, args=(vm, shots, number), daemon=True).start()
        reason = vm.wait(args.install_timeout)
        boots.append({"boot": number, "dtb": fdt, "network": vm.nic, "seconds": round(vm.uptime(), 1), "ended": reason})
        log(f"  завершилась за {boots[-1]['seconds']} с: {reason}")
        if reason != "guest-reset":
            break
    text = fat_read(card, "medosmotr/setup.log").decode(errors="replace")
    (work / "setup.log").write_text(text)
    stages = setup_stages(text)
    browser = re.search(r"экран: cage и браузер (\S+)", text)
    downloaded = re.findall(r"Need to get ([\d.,]+) ([kM]B)", text)
    ok = any("ГОТОВО. Когда приставка выключится" in s["text"] for s in stages)
    interrupted = [b for b in boots[:-1] if str(b["ended"]).startswith("setup-error")]
    return {
        "ok": ok and boots[-1]["ended"] == "guest-shutdown",
        # Установка оборвалась и была продолжена повторным включением с той же картой.
        "resumed_after": interrupted[-1]["ended"].split(": ", 1)[1] if interrupted else None,
        "boots": boots,
        "wall_s": round(time.monotonic() - began, 1),
        "dtb_state": fat_read(card, "medosmotr/dtb.state").decode(errors="replace").splitlines(),
        "card_conf_key_erased": "DEVICE_KEY=\n"
        in fat_read(card, "medosmotr/card.conf").decode(errors="replace") + "\n",
        "program_install_s": seconds_between(stages, "Установка программы терминала", "Программа установлена"),
        # Пакеты Python лежали на карте — pypi.org приставке не понадобился.
        "python_packages_from_card": "пакеты Python взяты из" in text,
        # Браузер экрана: наше окно на WebKitGTK, а где для него нет пакетов — cog.
        "kiosk_browser": browser.group(1) if browser else None,
        # Сколько системных пакетов приставка скачала из хранилища Ubuntu, МБ.
        "system_packages_downloaded_mb": round(
            sum(float(value.replace(",", ".")) / (1024 if unit == "kB" else 1) for value, unit in downloaded), 1
        ),
        "transfer_s": seconds_between(stages, "Перенос системы во встроенную память", "Перенос завершён"),
        "stages": stages,
        "emmc_labels_after": disk_labels(emmc),
        # Папка установки (с настройками карты) не должна остаться во встроенной памяти.
        "card_folder_left_on_internal": bool(fat_read(emmc, "medosmotr/setup.sh")),
        # VIDEO=auto в card.conf: принудительный видеорежим образа убран и на карте, и после переноса.
        "forced_video_mode_removed": b"video=" not in fat_read(card, "uEnv.txt") + fat_read(emmc, "uEnv.txt"),
    }


def progress_shots(vm: Vm, shots: Path, number: int) -> None:
    """Снимки экрана приставки по ходу установки: что видит человек без клавиатуры.

    Три снимка по времени и один — когда в журнале на карте появилась строка «ГОТОВО»:
    после неё установка ждёт десять секунд и выключает приставку.
    """
    moments = [120.0, 420.0, 900.0]
    while vm.proc is not None and vm.proc.poll() is None:
        time.sleep(3)
        try:
            if moments and vm.uptime() >= moments[0]:
                vm.screenshot(shots / f"install-boot{number}-{4 - len(moments)}.png")
                moments.pop(0)
            if vm.card is not None and "ГОТОВО." in fat_read(vm.card, "medosmotr/setup.log").decode(errors="replace"):
                vm.screenshot(shots / f"install-boot{number}-done.png")
                return
        except (OSError, SimError, subprocess.SubprocessError):
            return


async def cold_boot(args: argparse.Namespace, stand: rel.Stand, vm: Vm, shots: Path, name: str) -> dict[str, Any]:
    """Включение без карты: когда открылся вход, когда на экране появился QR-код."""
    before = device_row(stand)["pair_hash"]
    vm.start()
    # За экраном стенд следит с самого включения: «сервер выдал ссылку» ещё не значит, что человек
    # видит QR-код, — браузеру нужно время нарисовать страницу, а экран мог и остаться тёмным.
    screen = ScreenWatch(vm, shots / f"{name}.png")
    result: dict[str, Any] = {"dtb": vm.fdt}
    # Момент, когда QR-код готов, берётся из базы сервера: когда он выдал терминалу новую ссылку.
    result["qr_s"] = round(await wait_pairing(stand, vm, before, args.boot_timeout), 1)
    # Первое сообщение терминала серверу идёт под эмуляцией медленно, и расхождение часов в нём
    # завышено на время самого запроса; в отчёт идёт расхождение из следующих сообщений (раз в 15 с).
    result["clock_first_report_s"] = device_row(stand)["conditions"].get("clock_skew_s")
    first_report = time.monotonic()
    result["ssh_s"] = round(vm.wait_ssh(args.boot_timeout), 1)
    vm.tunnel_proc = vm.tunnel(args.kiosk_port, "127.0.0.1:8090")
    await rel.wait_qr(stand, timeout=180)  # и страница экрана терминала действительно показывает QR-код
    result["guest"] = guest_boot_times(vm)
    result["clock"] = clock_state(vm)
    await asyncio.sleep(max(0.0, first_report + 40 - time.monotonic()))
    result["clock_seen_by_server_s"] = device_row(stand)["conditions"].get("clock_skew_s")
    result["screen_s"] = await screen.result(300)
    result["screenshot"] = f"{name}.png"
    if result["screen_s"] is None:
        raise SimError("QR-код готов, но экран приставки остался тёмным. Журнал экрана:\n" + kiosk_journal(vm))
    return result


# Доля белых точек на снимке экрана. Чёрный экран и надпись «Терминал запускается» — 0, консоль
# с текстом — до 0,04, страница с QR-кодом — около 0,16 (белое на ней — только поле под QR-кодом).
# Целиком белый экран — пустое окно браузера, а не QR-код.
QR_WHITE = 0.08
QR_WHITE_MAX = 0.5


def qr_on_screen(white: float | None) -> bool:
    return white is not None and QR_WHITE < white < QR_WHITE_MAX


def text_on_page_background(look: Look | None) -> bool:
    """Светлая надпись на фоне страницы терминала, без QR-кода: «Терминал запускается» или «Подключение…»."""
    return look is not None and look.page > 0.8 and 0.002 < look.light < 0.08 and look.white < 0.01


class ScreenWatch:
    """Снимает экран приставки раз в три секунды, пока на нём не появится страница с QR-кодом.

    Работает отдельным потоком с момента включения: вход по ssh под эмуляцией занимает десятки
    секунд, и снимок, сделанный после него, показал бы только, что QR-код «уже есть».
    """

    def __init__(self, vm: Vm, shot: Path) -> None:
        self.vm, self.shot = vm, shot
        self.seen_s: float | None = None
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self) -> None:
        while not self.stop.is_set() and self.vm.proc is not None and self.vm.proc.poll() is None:
            try:
                white = self.vm.screenshot(self.shot)
            except (OSError, SimError, subprocess.SubprocessError):
                return
            if qr_on_screen(white):
                self.seen_s = round(self.vm.uptime(), 1)
                return
            self.stop.wait(3)

    async def result(self, timeout: float) -> float | None:
        """Секунды от включения до QR-кода на экране; None — за timeout секунд он не появился."""
        deadline = time.monotonic() + timeout
        while self.thread.is_alive() and time.monotonic() < deadline:
            await asyncio.sleep(1)
        self.stop.set()
        self.thread.join(40)
        return self.seen_s


async def wait_screen(vm: Vm, shot: Path, timeout: float) -> float | None:
    """Ждёт светлую страницу с QR-кодом на снимке экрана. Возвращает время от включения или None."""
    deadline = time.monotonic() + timeout
    while True:
        white = vm.screenshot(shot)
        if qr_on_screen(white):
            return round(vm.uptime(), 1)
        if time.monotonic() > deadline:
            return None
        await asyncio.sleep(5)


def kiosk_journal(vm: Vm) -> str:
    """Что systemd писал о службе экрана и что писали сами композитор и браузер.

    Это два разных запроса: сеанс экрана система ведёт отдельно от службы, и строки композитора
    по имени службы не находятся.
    """
    return vm.ssh(
        "journalctl -b -u medosmotr-kiosk.service --no-pager -o cat -n 15; "
        "journalctl -b -t cage --no-pager -o cat -n 40",
        check=False,
    ).strip()


async def phase_card_readd(vm: Vm, shots: Path) -> dict[str, Any]:
    """Видеокарта «появилась» при уже работающем экране: экран должен перезапуститься и показать QR-код.

    Так воспроизводится чёрный экран, найденный на этой модели: система опознала видеокарту позже
    запуска экрана, композитор второй раз попросил её у службы сеансов, и та отозвала уже выданную.
    Здесь то же сообщение посылается нарочно; экран перезапускает правило medosmotr-kiosk.rules.
    """
    pid = "systemctl show medosmotr-kiosk.service -p ExecMainPID --value"
    before = vm.ssh(pid).strip()
    began = time.monotonic()
    vm.ssh("udevadm trigger --action=add --subsystem-match=drm --sysname-match='card[0-9]'")
    while True:
        after = vm.ssh(pid, check=False).strip()
        if after not in ("", "0", before):
            break
        if time.monotonic() - began > 120:
            raise SimError("видеокарта «появилась» заново, а экран за 120 с не перезапустился:\n" + kiosk_journal(vm))
        await asyncio.sleep(2)
    restarted = round(time.monotonic() - began, 1)
    if await wait_screen(vm, shots / "screen-after-card-readd.png", 300) is None:
        raise SimError("после перезапуска экрана QR-код на нём не появился:\n" + kiosk_journal(vm))
    return {
        "restart_s": restarted,
        "to_qr_s": round(time.monotonic() - began, 1),
        "screenshot": "screen-after-card-readd.png",
    }


async def phase_waiting_text(vm: Vm, shots: Path) -> dict[str, Any]:
    """Экран без программы терминала: на нём надпись «Терминал запускается», а когда программа заработала — QR-код.

    Программе на время шага запрещён запуск (условие в добавке к её службе), экран перезапущен.
    Страницу «Подключение…» в это время показать некому — её отдаёт программа, — поэтому светлая
    надпись на фоне страницы здесь может быть только надписью самого окна.
    """
    hold = "/run/systemd/system/medosmotr-device.service.d"
    agent = "systemctl is-active medosmotr-device.service"
    shot = shots / "screen-waiting.png"
    vm.ssh(
        f"mkdir -p {hold} && printf '[Unit]\\nConditionPathExists=/nonexistent\\n' > {hold}/hold.conf"
        " && systemctl daemon-reload && systemctl stop medosmotr-device.service",
        timeout=300,
    )
    try:
        vm.ssh("systemctl restart medosmotr-kiosk.service", timeout=300)
        began = time.monotonic()
        while not text_on_page_background(vm.look(shot)):
            if time.monotonic() - began > 240:
                raise SimError(
                    "программа терминала остановлена, а надписи «Терминал запускается» на экране нет:\n"
                    + kiosk_journal(vm)
                )
            await asyncio.sleep(3)
        text_s = round(time.monotonic() - began, 1)
        # Надпись должна держаться. И программа всё это время должна стоять — иначе шаг ничего не проверил.
        await asyncio.sleep(15)
        if not text_on_page_background(vm.look(shot)):
            raise SimError("надпись «Терминал запускается» появилась и пропала:\n" + kiosk_journal(vm))
        if vm.ssh(agent, check=False).strip() == "active":
            raise SimError("программу терминала не удалось удержать остановленной — шаг ничего не проверил")
    finally:
        vm.ssh(f"rm -rf {hold}; systemctl daemon-reload", check=False)
    began = time.monotonic()
    vm.ssh("systemctl start --no-block medosmotr-device.service")
    if await wait_screen(vm, shots / "screen-after-waiting.png", 300) is None:
        raise SimError("программа терминала запущена, а QR-код на экране не появился:\n" + kiosk_journal(vm))
    return {"text_s": text_s, "to_qr_s": round(time.monotonic() - began, 1), "screenshot": "screen-waiting.png"}


def device_row(stand: rel.Stand) -> dict[str, Any]:
    """Что сервер стенда знает о терминале: выданная ссылка для QR-кода и условия работы."""
    database = stand.database_url.split("///", 1)[1]
    for _ in range(50):
        try:
            con = sqlite3.connect(f"file:{database}?mode=ro", uri=True, timeout=2)
            try:
                row = con.execute(
                    "SELECT pair_hash, conditions FROM devices WHERE serial = ?", (rel.SERIAL,)
                ).fetchone()
            finally:
                con.close()
        except sqlite3.OperationalError:
            time.sleep(0.1)  # сервер как раз пишет
            continue
        if row is None:
            break
        return {"pair_hash": row[0], "conditions": json.loads(row[1] or "{}")}
    return {"pair_hash": None, "conditions": {}}


async def wait_pairing(stand: rel.Stand, vm: Vm, before: str | None, timeout: float) -> float:
    """Секунды от включения до момента, когда сервер выдал терминалу ссылку для QR-кода.

    Через ssh этот момент не поймать: под эмуляцией сам вход занимает 15–20 с.
    """
    deadline = time.monotonic() + timeout
    row: dict[str, Any] = {}
    while time.monotonic() < deadline:
        if vm.proc is not None and vm.proc.poll() is not None:
            raise SimError(f"машина «{vm.name}» выключилась, не показав QR-код")
        row = device_row(stand)
        if row["pair_hash"] and row["pair_hash"] != before:
            return vm.uptime()
        await asyncio.sleep(0.25)
    raise SimError(
        f"сервер не выдал терминалу ссылку для QR-кода за {timeout:.0f} с; условия терминала: {row.get('conditions')}"
    )


def clock_state(vm: Vm) -> dict[str, Any]:
    """Часы приставки после включения: батарейки нет, время берётся из последней записи на диске."""

    def journal(unit: str, needle: str) -> str:
        return vm.ssh(f"journalctl -b -u {unit} -o cat --no-pager | grep -m1 '{needle}'", check=False).strip()

    return {
        "battery_clock": bool(vm.ssh("ls /sys/class/rtc 2>/dev/null", check=False).strip()),
        "ntp_synchronized": vm.ssh("timedatectl show -p NTPSynchronized --value", check=False).strip() == "yes",
        "restored_from_disk": journal("systemd-timesyncd.service", "restored from recorded timestamp"),
        "clock_service": journal("medosmotr-clock.service", "medosmotr-clock:"),
    }


def age_saved_clock(emmc: Path, work: Path, hours: float) -> None:
    """«Приставка пролежала выключенной»: запись о времени на её диске делается старше.

    Часов с батарейкой нет, поэтому после включения система начинает с времени, которое
    служба времени сохранила на диск перед выключением.
    """
    with Loop(emmc) as disk:
        root = disk.mount(2, work / "mnt" / "emmc-root")
        saved = root / "var/lib/systemd/timesync/clock"
        if not saved.exists():
            raise SimError("на диске приставки нет записи службы времени — состарить нечего")
        moment = time.time() - hours * 3600
        os.utime(saved, (moment, moment))


def guest_boot_times(vm: Vm) -> dict[str, Any]:
    """Отметки самой системы: секунды от запуска ядра."""
    out: dict[str, Any] = {}
    analyze = vm.ssh("systemd-analyze 2>/dev/null | head -n1", check=False).strip()
    out["systemd_analyze"] = analyze
    for unit in ("medosmotr-device.service", "medosmotr-kiosk.service", "multi-user.target", "network-online.target"):
        raw = vm.ssh(f"systemctl show {unit} -p ActiveEnterTimestampMonotonic --value", check=False).strip()
        if raw.isdigit() and int(raw) > 0:
            out[unit] = round(int(raw) / 1e6, 1)
    # Сколько сверка часов с сервером задержала запуск программы.
    raw = vm.ssh(
        "systemctl show medosmotr-clock.service -p ExecMainStartTimestampMonotonic -p ExecMainExitTimestampMonotonic --value",
        check=False,
    ).split()
    if len(raw) == 2 and all(v.isdigit() and int(v) > 0 for v in raw):
        out["medosmotr-clock.service"] = {
            "start": round(int(raw[0]) / 1e6, 1),
            "took": round((int(raw[1]) - int(raw[0])) / 1e6, 1),
        }
    return out


def guest_facts(vm: Vm) -> dict[str, Any]:
    facts: dict[str, Any] = {}
    facts["cpu"] = vm.ssh("lscpu | grep -E 'Model name|^CPU\\(s\\)|Architecture' | tr -s ' '").strip().splitlines()
    facts["mem_total_mb"] = int(vm.ssh("awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo"))
    facts["mem_available_mb"] = int(vm.ssh("awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo"))
    facts["root"] = vm.ssh("findmnt -no SOURCE,LABEL,FSTYPE /").strip()
    facts["boot"] = vm.ssh("findmnt -no SOURCE,LABEL,FSTYPE /boot").strip()
    size, used = vm.ssh("df -BM --output=size,used / | tail -n1").split()
    facts["root_size_mb"], facts["root_used_mb"] = int(size.rstrip("M")), int(used.rstrip("M"))
    facts["os"] = vm.ssh(". /etc/os-release; echo $PRETTY_NAME").strip()
    facts["kernel"] = vm.ssh("uname -r").strip()
    facts["program"] = vm.ssh("medosmotr-device version | head -n1").strip()
    facts["agent_rss_mb"] = round(
        int(vm.ssh("systemctl show medosmotr-device -p MemoryCurrent --value").strip() or 0) / MIB, 1
    )
    # Экран работает в сеансе своего пользователя, а не в группе процессов службы: считаем по процессам.
    facts["kiosk_rss_mb"] = round(
        float(vm.ssh("ps -u medosmotr-kiosk -o rss= | awk '{s += $1} END {print s / 1024}'").strip() or 0), 1
    )
    facts["units"] = vm.ssh(
        "systemctl is-active medosmotr-device medosmotr-kiosk medosmotr-maint.path medosmotr-clock.timer; "
        "systemctl is-enabled medosmotr-card.service 2>&1",
        check=False,  # is-enabled отвечает кодом 1, если служба выключена, — это тоже ответ
    ).split()
    facts["root_password_locked"] = vm.ssh("passwd -S root | awk '{print $2}'").strip() == "L"
    facts["installed_from_card"] = vm.ssh("cat /etc/medosmotr/installed-from-card").strip()
    facts["config_mode"] = vm.ssh("stat -c '%a %U:%G' /etc/medosmotr/device.toml").strip()
    return facts


def benchmark(vm: Vm) -> dict[str, Any]:
    """Насколько быстр процессор симулятора: те же замеры можно повторить на настоящей плате."""
    out: dict[str, Any] = {}
    seven = vm.ssh("7z b -mmt4 2>/dev/null | grep -E '^(Avr|Tot):'", timeout=1800, check=False)
    found = re.search(r"Tot:\s+\d+\s+\d+\s+(\d+)", seven)
    out["7zip_mips_4_threads"] = int(found.group(1)) if found else None
    single = vm.ssh("7z b -mmt1 2>/dev/null | grep -E '^Tot:'", timeout=1800, check=False)
    found = re.search(r"Tot:\s+\d+\s+\d+\s+(\d+)", single)
    out["7zip_mips_1_thread"] = int(found.group(1)) if found else None
    # Запись видео осмотра: тот же кодировщик и те же размеры, что в настройках терминала.
    for label, extra in (("x264_720p15_default", ""), ("x264_720p15_ultrafast", "-preset ultrafast -crf 28")):
        text = vm.ssh(
            "ffmpeg -hide_banner -nostats -f lavfi -i testsrc2=size=1280x720:rate=15 -t 20 "
            f"-c:v libx264 {extra} -pix_fmt yuv420p -benchmark -f null - 2>&1 | grep -E 'rtime|bench: utime'",
            timeout=3600,
            check=False,
        )
        found = re.search(r"rtime=([\d.]+)s", text)
        if found:
            seconds = float(found.group(1))
            out[label] = {"encode_s_for_20s_video": round(seconds, 1), "fps": round(300 / seconds, 1)}
    return out


async def phase_exams(stand: rel.Stand, count: int, people: list[dict[str, str]]) -> dict[str, Any]:
    """Осмотры на эмуляторах приборов. Работники заводятся один раз на весь прогон: список общий."""
    api = rel.Api(stand.url)
    medic = rel.Medic(api)
    try:
        if not people:
            people.extend(await rel.make_people(api, 4))
        medic.start()
        exams = [await rel.full_exam(stand, api, people[i % len(people)], medic) for i in range(count)]
        timings = rel.exam_timings(exams, stand.sim_speed)
        timings["completed"] = sum(1 for e in exams if e.final and e.final["state"] == "completed")
        timings["decisions"] = [e.final["decision"] if e.final else None for e in exams]
        return timings
    finally:
        await medic.stop()
        await api.http.aclose()


async def phase_kill(stand: rel.Stand, vm: Vm, times: int) -> dict[str, Any]:
    """Гибель программы терминала: через сколько секунд QR-код снова на экране."""
    values, commands = [], []
    async with httpx.AsyncClient(timeout=1.0) as http:
        for _ in range(times):
            await rel.wait_qr(stand)
            asked = rel.now()
            # Только главный процесс: так гибнет сама программа; её помощников (запись с камеры)
            # systemd уберёт при перезапуске.
            vm.ssh("systemctl kill --kill-whom=main -s KILL medosmotr-device.service")
            began = rel.now()  # команда выполнена — программа убита; отсчёт идёт отсюда
            gone, deadline = False, began + 180
            while True:
                try:
                    state = (await http.get(f"{stand.kiosk}/state")).json()
                except (httpx.HTTPError, ValueError):
                    state = None
                if state is None:
                    gone = True  # страницу экрана отдаёт сама программа: пока её нет, нет и ответа
                elif gone and state.get("mode") == "idle" and state.get("pairing_url"):
                    break
                if rel.now() > deadline:
                    raise SimError(f"после гибели программы QR-код не вернулся за 180 с (экран: {state})")
                await asyncio.sleep(0.02)
            values.append(round(rel.now() - began, 2))
            commands.append(round(began - asked, 2))
            await asyncio.sleep(2)
    restarts = vm.ssh("systemctl show medosmotr-device -p NRestarts --value").strip()
    return {"to_qr_s": values, "kill_command_s": commands, "restarts_counted_by_systemd": int(restarts or 0)}


def write_summary(report: dict[str, Any]) -> str:
    lines = []
    install, boot, bench = report.get("install"), report.get("cold_boot"), report.get("benchmark")
    if install:
        tried = ", ".join(f"{b['dtb']} ({'сеть есть' if b['network'] else 'сети нет'})" for b in install["boots"])
        lines.append(
            f"Установка с карты: {'прошла' if install['ok'] else 'НЕ ПРОШЛА'} за {install['wall_s'] / 60:.0f} мин, "
            f"загрузок {len(install['boots'])}: {tried}. Программа ставилась {install['program_install_s']} с, "
            f"перенос во встроенную память — {install['transfer_s']} с. После переноса во встроенной памяти: "
            f"{', '.join(install['emmc_labels_after'])}."
        )
    if boot:
        lines.append(
            f"Холодный запуск без карты: QR-код готов через {boot['qr_s']} с после включения, "
            f"виден на экране через {boot['screen_s']} с "
            f"(служба терминала — на {boot['guest'].get('medosmotr-device.service')} с от запуска ядра)."
        )
    if report.get("exams"):
        exams = report["exams"]
        lines.append(
            f"Осмотры: {exams['completed']} из {exams['exams']} завершены; сама программа забирает "
            f"{exams['software_s'].get('median')} с на осмотр."
        )
    if report.get("kill"):
        lines.append(f"Гибель программы: QR-код снова на экране через {report['kill']['to_qr_s']} с.")
    if report.get("card_readd"):
        lines.append(
            "Видеокарта «появилась» заново при работающем экране: экран перезапустился, QR-код снова виден "
            f"через {report['card_readd']['to_qr_s']} с."
        )
    if report.get("waiting_text"):
        waiting = report["waiting_text"]
        lines.append(
            f"Экран без программы терминала: надпись «Терминал запускается» через {waiting['text_s']} с после "
            f"перезапуска экрана; программа запущена — QR-код через {waiting['to_qr_s']} с."
        )
    if report.get("reboot"):
        lines.append(
            f"Включение после {report['reboot'].get('off_hours', 0)} ч простоя: QR-код готов через "
            f"{report['reboot']['qr_s']} с; часы: {report['reboot'].get('clock', {}).get('clock_service', '—')}"
        )
    if bench:
        lines.append(
            f"Процессор симулятора: 7-Zip {bench.get('7zip_mips_4_threads')} MIPS на 4 потоках; "
            f"запись видео 1280×720: {bench.get('x264_720p15_default', {}).get('fps')} кадров/с обычными "
            f"настройками, {bench.get('x264_720p15_ultrafast', {}).get('fps')} — упрощёнными (нужно 15)."
        )
    return "\n".join(lines)


OFF_HOURS = 12  # на сколько «выключают» приставку перед вторым включением


async def run(args: argparse.Namespace, work: Path, report: dict[str, Any]) -> None:
    shots = work / "shots"
    shots.mkdir(exist_ok=True)
    if not (work / "id").exists():
        sh("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "boxsim", "-f", work / "id")
    public_key = (work / "id.pub").read_text().strip()

    stand = rel.Stand(work, None)
    stand.kiosk = f"http://127.0.0.1:{args.kiosk_port}"
    stand.sim_speed = args.sim_speed
    seeded = stand.cli("seed-demo", "--device-serial", rel.SERIAL, "--device-key", rel.KEY)
    if seeded.returncode:
        raise SimError("не удалось подготовить базу сервера: " + seeded.stderr[-400:])
    stand.start_server()
    emmc = work / "emmc.img"
    vm: Vm | None = None
    try:
        if args.resume_install:
            # Повторное включение с той же картой после оборванной установки.
            previous = json.loads(args.resume_install.read_text(encoding="utf-8"))
            card = work / "card.img"
            refresh_card(card, work, f"http://10.0.2.2:{stand.port}")
            log("Повторное включение с той же картой: установка должна продолжиться с места остановки")
            report["emmc_labels_before"] = previous.get("emmc_labels_before", [])
            report["install"] = phase_install(args, work, card, emmc, shots, previous=previous["install"])
            if not report["install"]["ok"]:
                raise SimError("установка с карты не дошла до конца, см. setup.log и serial-card*.log")
        elif not args.skip_install:
            base = build_base(args.cloud_image, work)
            card = make_card(base, work, card_conf(stand, public_key, args))
            emmc = build_emmc(work)
            report["emmc_labels_before"] = disk_labels(emmc)
            report["install"] = phase_install(args, work, card, emmc, shots)
            if not report["install"]["ok"]:
                raise SimError("установка с карты не дошла до конца, см. setup.log и serial-card*.log")
        else:
            # Сервер запущен заново на другом порту: адрес в настройках терминала поправит первая загрузка.
            report["note_skip_install"] = "установка взята из прошлого прогона"

        log("Холодный запуск без карты: только встроенная память")
        vm = Vm(work, None, emmc, args.ssh_port, nic=True, name="emmc1")
        if args.skip_install:
            vm.start()
            vm.wait_ssh(args.boot_timeout)
            vm.ssh(f"sed -i -E 's|^url = .*|url = \"http://10.0.2.2:{stand.port}\"|' /etc/medosmotr/device.toml")
            vm.ssh("systemctl poweroff", check=False)
            vm.wait(300)
            vm = Vm(work, None, emmc, args.ssh_port, nic=True, name="emmc1")
        report["cold_boot"] = await cold_boot(args, stand, vm, shots, "screen-after-boot")
        log(
            f"  QR-код готов через {report['cold_boot']['qr_s']} с, "
            f"на экране виден через {report['cold_boot']['screen_s']} с"
        )
        report["password_login_refused"] = vm.password_login_refused()
        report["facts"] = guest_facts(vm)

        log(f"Осмотры на эмуляторах приборов: {args.exams}")
        people: list[dict[str, str]] = []
        report["exams"] = await phase_exams(stand, args.exams, people)
        report["verify"] = rel.verify(stand)
        vm.screenshot(shots / "screen-after-exams.png")

        log("Гибель программы терминала")
        report["kill"] = await phase_kill(stand, vm, 3)

        log("Видеокарта «появилась» заново при работающем экране")
        report["card_readd"] = await phase_card_readd(vm, shots)

        log("Экран без программы терминала")
        report["waiting_text"] = await phase_waiting_text(vm, shots)

        log(f"Выключение на ночь: запись о времени на диске состарена на {OFF_HOURS} ч, включение заново")
        vm.kill_tunnel()
        vm.ssh("systemctl poweroff", check=False)
        vm.wait(300)
        age_saved_clock(emmc, work, OFF_HOURS)
        vm = Vm(work, None, emmc, args.ssh_port, nic=True, name="emmc2")
        report["reboot"] = await cold_boot(args, stand, vm, shots, "screen-after-reboot")
        report["reboot"]["off_hours"] = OFF_HOURS
        report["after_reboot_exam"] = await phase_exams(stand, 1, people)

        if not args.skip_benchmark:
            log("Замер процессора симулятора (7-Zip, запись видео)")
            vm.ssh(
                "apt-get install -y -q 7zip >/dev/null 2>&1 || apt-get install -y -q p7zip-full >/dev/null 2>&1",
                timeout=900,
                check=False,
            )
            vm.ssh("systemctl stop medosmotr-kiosk.service", check=False)
            report["benchmark"] = benchmark(vm)
            vm.ssh("systemctl start medosmotr-kiosk.service", check=False)
        vm.kill_tunnel()
        vm.ssh("systemctl poweroff", check=False)
        vm.wait(300)
    finally:
        if vm is not None:
            vm.kill()
        stand.stop()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cloud-image", type=Path, help="noble-server-cloudimg-arm64.img с cloud-images.ubuntu.com")
    parser.add_argument("--work", type=Path, required=True, help="рабочая папка (нужно около 12 ГБ)")
    parser.add_argument("--out", type=Path, help="куда записать отчёт (JSON)")
    parser.add_argument("--board-dtb", default="meson-sm1-x96-max-plus-2101.dtb", help="«родной» файл описания платы")
    parser.add_argument("--exams", type=int, default=5)
    parser.add_argument("--sim-speed", type=float, default=0.2, help="скорость эмуляторов приборов (1 — как в жизни)")
    parser.add_argument("--ssh-port", type=int, default=rel.free_port())
    parser.add_argument("--kiosk-port", type=int, default=rel.free_port())
    parser.add_argument("--install-timeout", type=float, default=5400)
    parser.add_argument("--boot-timeout", type=float, default=900)
    parser.add_argument("--skip-install", action="store_true", help="взять встроенную память из прошлого прогона")
    parser.add_argument(
        "--resume-install",
        type=Path,
        metavar="ОТЧЁТ",
        help="установка в прошлом прогоне оборвалась: включить приставку с той же картой ещё раз (отчёт того прогона)",
    )
    parser.add_argument("--skip-benchmark", action="store_true")
    args = parser.parse_args()
    if os.geteuid() != 0:
        print("Нужен root: образы подключаются как диски", file=sys.stderr)
        return 2
    for tool in ("qemu-system-aarch64", "qemu-img", "cloud-localds", "mcopy", "sfdisk", "ssh"):
        if shutil.which(tool) is None:
            print(f"Не найдена программа {tool}", file=sys.stderr)
            return 2
    fresh = not args.skip_install and not args.resume_install
    if fresh and (args.cloud_image is None or not args.cloud_image.exists()):
        print("Нужен образ Ubuntu для ARM: --cloud-image noble-server-cloudimg-arm64.img", file=sys.stderr)
        return 2
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)

    report: dict[str, Any] = {
        "meta": {
            "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "box": BOX,
            "board_dtb": args.board_dtb,
            "host_cpu": rel.cpu_name(),
            "host_cores": os.cpu_count(),
            "qemu": sh("qemu-system-aarch64", "--version", capture=True).splitlines()[0],
            "note": (
                "Симулятор: показатели приставки, но не её чип. Загрузчик, ядро Armbian и armbian-install "
                "заменены стендом, ядром Ubuntu и заглушкой. Приборы — эмуляторы."
            ),
        }
    }
    failure = ""
    began = time.monotonic()
    try:
        asyncio.run(run(args, work, report))
    except (SimError, rel.StandError, subprocess.SubprocessError, OSError, KeyError) as exc:
        failure = f"{type(exc).__name__}: {exc}"
    report["meta"]["wall_s"] = round(time.monotonic() - began, 1)
    report["ok"] = not failure
    if failure:
        report["failure"] = failure
    if args.out:
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print()
    print(write_summary(report))
    if failure:
        print("\nНЕ ПРОШЛО:", failure)
        print("журналы:", work)
    return 1 if failure else 0


if __name__ == "__main__":
    raise SystemExit(main())
