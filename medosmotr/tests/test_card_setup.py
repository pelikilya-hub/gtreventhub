"""Установка терминала с карты: логика сценария deploy/device/card/setup.sh.

Сценарий выполняется на приставке от root и перезагружает её, поэтому здесь его функции
вызываются по отдельности, в подставной обстановке: вместо раздела карты, /sys и команды ip —
временные папки и подставная команда. Перезагрузка заменена выходом с кодом 75.
"""

from __future__ import annotations

import http.server
import os
import re
import shutil
import socket
import subprocess
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SETUP = ROOT / "deploy" / "device" / "card" / "setup.sh"
MODEL_DB = ROOT / "tools" / "boxsim" / "standin" / "model_database.conf"
EXAMPLE = ROOT / "deploy" / "device" / "device.example.toml"
REBOOT = 75

BASE = "meson-sm1-x96-max-plus.dtb"
V2101 = "meson-sm1-x96-max-plus-2101.dtb"
Q2 = "meson-sm1-x96-max-plus-q2.dtb"
M100 = "meson-sm1-x96-max-plus-100m.dtb"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="нужен bash")


class Box:
    """Подставная приставка: раздел карты, файлы описания платы, сеть и Bluetooth по правилам теста."""

    def __init__(
        self, tmp: Path, conf: str = "DTB=auto\nNET_WAIT=0\n", dtbs: tuple[str, ...] = (BASE, V2101, Q2, M100)
    ):
        self.card = tmp / "boot" / "medosmotr"
        self.boot = tmp / "boot"
        self.sys = tmp / "sys"
        self.bin = tmp / "bin"
        for folder in (self.card, self.boot / "dtb" / "amlogic", self.sys / "class" / "bluetooth", self.bin):
            folder.mkdir(parents=True)
        for name in dtbs:
            (self.boot / "dtb" / "amlogic" / name).write_text("dtb")
        (self.boot / "uEnv.txt").write_text(f"LINUX=/zImage\nFDT=/dtb/amlogic/{M100}\nAPPEND=root=LABEL=ROOTFS\n")
        (self.card / "card.conf").write_text(conf)
        self.net_with: set[str] = set()
        self.bt_with: set[str] = set()
        self.mem_with: set[str] = set()  # с какими файлами видна встроенная память
        (self.sys / "block" / "mmcblk1").mkdir(parents=True)  # карта, с которой «загружена» система
        (self.sys / "block" / "zram0").mkdir()  # диск подкачки в памяти — не встроенная память
        # Подставная команда ip: маршрут есть, только если текущий файл описания платы — «рабочий».
        ip = self.bin / "ip"
        ip.write_text(
            "#!/bin/bash\n"
            f'current="$(sed -n -E "s|^FDT=.*/||p" "{self.boot}/uEnv.txt")"\n'
            f'grep -qxF "$current" "{tmp}/net-with" 2>/dev/null && echo "default via 192.0.2.1 dev eth0"\n'
            "exit 0\n"
        )
        ip.chmod(0o755)
        self.tmp = tmp

    def dtb(self) -> str:
        uenv = self.boot / "uEnv.txt"
        if not uenv.exists():
            return ""
        line = next(x for x in uenv.read_text().splitlines() if x.startswith("FDT="))
        return line.rsplit("/", 1)[-1]

    def state(self) -> list[str]:
        path = self.card / "dtb.state"
        return path.read_text().splitlines() if path.exists() else []

    def run(self, script: str, **env: str) -> subprocess.CompletedProcess[str]:
        (self.tmp / "net-with").write_text("\n".join(sorted(self.net_with)) + "\n")
        hci = self.sys / "class" / "bluetooth" / "hci0"
        if self.dtb() in self.bt_with:
            hci.mkdir(exist_ok=True)
        elif hci.exists():
            hci.rmdir()
        emmc = self.sys / "block" / "mmcblk2"
        if self.dtb() in self.mem_with:
            emmc.mkdir(exist_ok=True)
            (emmc / "removable").write_text("0\n")
        elif emmc.exists():
            shutil.rmtree(emmc)
        return subprocess.run(
            ["bash", "-c", f'source "{SETUP}"; {script}'],
            env={
                "PATH": f"{self.bin}:{os.environ['PATH']}",
                "LANG": "C.UTF-8",
                "MEDOSMOTR_CARD_DIR": str(self.card),
                "MEDOSMOTR_BOOT_DIR": str(self.boot),
                "MEDOSMOTR_SYS_DIR": str(self.sys),
                "MEDOSMOTR_MODEL_DB": str(MODEL_DB),
                "MEDOSMOTR_ROOT_DISK": "mmcblk1",
                "MEDOSMOTR_NO_TTY": "1",
                "MEDOSMOTR_NO_REBOOT": "1",
                **env,
            },
            capture_output=True,
            text=True,
            timeout=60,
        )

    def boots_until_settled(self, limit: int = 12) -> tuple[int, subprocess.CompletedProcess[str]]:
        """Запускать подбор, пока он просит перезагрузку. Возвращает число загрузок и последний итог."""
        for count in range(1, limit + 1):
            done = self.run("stage_dtb")
            if done.returncode != REBOOT:
                return count, done
        raise AssertionError("подбор файла описания платы не остановился: " + "\n".join(self.state()))


@pytest.fixture
def box(tmp_path: Path) -> Box:
    return Box(tmp_path)


# ------------------------------------------------------------------ card.conf


def test_conf_values_are_read_without_running_the_file(box: Box) -> None:
    (box.card / "card.conf").write_text(
        "# пояснение\r\n"
        "SERVER_URL=https://old.example.ru\r\n"
        "SERVER_URL = не эта строка\r\n"
        '  DEVICE_SERIAL="T-0042"  \r\n'
        "SERVER_URL=https://medosmotr.example.ru\r\n"
        "DTB_CANDIDATES=a.dtb b.dtb  c.dtb\r\n"
        "EVIL=$(touch /tmp/should-not-exist-medosmotr)\r\n"
        "EMPTY=\r\n"
    )
    done = box.run(
        "conf_get SERVER_URL; conf_get DEVICE_SERIAL; conf_get DTB_CANDIDATES; conf_get EMPTY запасное; "
        "conf_get MISSING нет; conf_get EVIL"
    )
    assert done.stdout.splitlines() == [
        "https://medosmotr.example.ru",
        "T-0042",
        "a.dtb b.dtb  c.dtb",
        "запасное",
        "нет",
        "$(touch /tmp/should-not-exist-medosmotr)",
    ]
    assert not Path("/tmp/should-not-exist-medosmotr").exists()  # noqa: S108


def test_conf_set_replaces_and_appends(box: Box) -> None:
    (box.card / "card.conf").write_text("DEVICE_KEY=секрет\nTO_INTERNAL=no\n")
    box.run('conf_set DEVICE_KEY ""; conf_set REINSTALL yes')
    assert (box.card / "card.conf").read_text() == "DEVICE_KEY=\nTO_INTERNAL=no\nREINSTALL=yes\n"


def test_interrupted_transfer_is_repeated_and_finished_one_is_not(box: Box) -> None:
    """Раздел системы во встроенной памяти без отметки о сверке — перенос оборвался: его повторяют.

    С отметкой там готовая система терминала: повторное включение с картой её не трогает,
    пока в card.conf не задано REINSTALL=yes.
    """
    (box.card / "card.conf").write_text("TO_INTERNAL=yes\n")
    assert box.run('internal_verdict ""').stdout.strip() == "redo"
    assert box.run('internal_verdict "60cee51c6a22dad0 2026-12-11T08:48:00Z"').stdout.strip() == "skip"
    (box.card / "card.conf").write_text("TO_INTERNAL=yes\nREINSTALL=yes\n")
    assert box.run('internal_verdict "60cee51c6a22dad0 2026-12-11T08:48:00Z"').stdout.strip() == "redo"


def test_boot_partition_becomes_optional_after_transfer(box: Box, tmp_path: Path) -> None:
    """Служебный раздел /boot не должен останавливать запуск терминала, если не подключился."""
    fstab = tmp_path / "fstab"
    fstab.write_text(
        "UUID=c9f7945b  /      ext4  defaults,noatime,errors=remount-ro  0 1\n"
        "LABEL=BOOT_EMMC  /boot  vfat  defaults  0 2\n"
        "# LABEL=OLD  /boot  vfat  defaults  0 2\n"
    )
    box.run(f"boot_optional {fstab}; boot_optional {fstab}")  # второй запуск ничего не меняет
    assert fstab.read_text().splitlines() == [
        "UUID=c9f7945b  /      ext4  defaults,noatime,errors=remount-ro  0 1",
        "LABEL=BOOT_EMMC  /boot  vfat  defaults,nofail  0 2",
        "# LABEL=OLD  /boot  vfat  defaults  0 2",
    ]
    assert box.run(f"boot_optional {tmp_path / 'нет-такого'}").returncode == 0


def test_values_with_quotes_are_refused_for_settings(box: Box) -> None:
    done = box.run("toml_safe \"https://a.example\"; echo $?; toml_safe 'a\"b'; echo $?; toml_safe 'a\\b'; echo $?")
    assert done.stdout.split() == ["0", "1", "1"]


# ------------------------------------------------- подбор файла описания платы


def test_first_file_with_network_is_kept(box: Box) -> None:
    box.net_with = {M100}
    boots, done = box.boots_until_settled()
    assert (boots, done.returncode) == (1, 0)
    assert box.dtb() == M100
    assert box.state() == [f"{M100} net=1 bt=0 mem=0", f"chosen {M100}"]


def test_files_are_tried_in_order_until_network_appears(box: Box) -> None:
    box.net_with = {Q2}
    boots, done = box.boots_until_settled()
    assert done.returncode == 0
    assert box.dtb() == Q2
    # Образ пришёл с файлом 100m; дальше — по списку: основной, 2101, q2.
    assert [line.split()[0] for line in box.state()] == [M100, BASE, V2101, Q2, "chosen"]
    assert boots == 4


def test_selection_does_not_run_again_after_choice(box: Box) -> None:
    box.net_with = {BASE}
    box.boots_until_settled()
    before = box.state()
    box.net_with = set()  # кабель вынули — выбранный файл не трогаем
    done = box.run("stage_dtb")
    assert done.returncode == 0 and box.state() == before and box.dtb() == BASE


def test_bluetooth_can_be_required(box: Box) -> None:
    (box.card / "card.conf").write_text("DTB=auto\nNET_WAIT=0\nDTB_REQUIRE_BT=yes\n")
    box.net_with = {BASE, Q2}
    box.bt_with = {Q2}
    boots, done = box.boots_until_settled()
    assert done.returncode == 0 and box.dtb() == Q2
    assert f"{BASE} net=1 bt=0 mem=0" in box.state() and f"{Q2} net=1 bt=1 mem=0" in box.state()


def test_without_bluetooth_anywhere_best_network_file_is_restored(box: Box) -> None:
    (box.card / "card.conf").write_text("DTB=auto\nNET_WAIT=0\nDTB_REQUIRE_BT=yes\n")
    box.net_with = {V2101}
    boots, done = box.boots_until_settled()
    assert done.returncode == 0
    assert box.dtb() == V2101 and box.state()[-1] == f"chosen {V2101}"
    assert boots == 5  # четыре файла и возврат к лучшему


def test_file_must_also_show_internal_memory_when_system_goes_there(box: Box) -> None:
    """Перенос включён: файл, с которым есть сеть, но не видна встроенная память, не годится."""
    (box.card / "card.conf").write_text("DTB=auto\nNET_WAIT=0\nTO_INTERNAL=yes\n")
    box.net_with = {BASE, Q2}
    box.mem_with = {Q2}
    boots, done = box.boots_until_settled()
    assert done.returncode == 0 and box.dtb() == Q2
    assert f"{BASE} net=1 bt=0 mem=0" in box.state() and f"{Q2} net=1 bt=0 mem=1" in box.state()
    # Без переноса хватает сети: остаётся первый файл с сетью.
    other = Box(box.tmp / "second")
    other.net_with, other.mem_with = {BASE, Q2}, {Q2}
    other.boots_until_settled()
    assert other.dtb() == BASE


def test_internal_memory_nowhere_keeps_network_file_and_skips_transfer(box: Box) -> None:
    (box.card / "card.conf").write_text("DTB=auto\nNET_WAIT=0\nTO_INTERNAL=yes\n")
    box.net_with = {V2101}
    boots, done = box.boots_until_settled()
    assert done.returncode == 0 and box.dtb() == V2101
    assert boots == 5  # четыре файла и возврат к тому, с которым есть сеть
    # Переносить некуда: шаг переноса сам отказывается, Android не тронут.
    fake = box.bin / "armbian-install"
    fake.write_text("#!/bin/bash\necho не должно вызываться; exit 9\n")
    fake.chmod(0o755)
    skipped = box.run("stage_transfer; echo дальше")
    assert skipped.returncode == 0 and "дальше" in skipped.stdout
    assert "встроенная память приставки системе не видна" in skipped.stdout
    assert "не должно вызываться" not in (box.card / "setup.log").read_text()


def test_no_network_with_any_file_stops_without_reboot_loop(box: Box) -> None:
    boots, done = box.boots_until_settled()
    assert done.returncode == 1 and boots == 4
    assert "сети нет ни с одним файлом" in done.stdout
    # Следующее включение не начинает перебор заново и не уходит в перезагрузки.
    again = box.run("stage_dtb")
    assert again.returncode == 1
    # Кабель подключили — тот же файл теперь годится.
    box.net_with = {box.dtb()}
    assert box.run("stage_dtb").returncode == 0
    assert box.state()[-1] == f"chosen {box.dtb()}"


def test_explicit_file_is_set_once(box: Box) -> None:
    (box.card / "card.conf").write_text(f"DTB={V2101}\n")
    assert box.run("stage_dtb").returncode == REBOOT
    assert box.dtb() == V2101
    assert box.run("stage_dtb").returncode == 0
    assert box.state() == []


def test_explicit_file_must_exist(box: Box) -> None:
    (box.card / "card.conf").write_text("DTB=meson-sm1-no-such.dtb\n")
    done = box.run("stage_dtb")
    assert done.returncode == 1 and box.dtb() == M100


def test_image_without_uenv_is_left_alone(box: Box) -> None:
    (box.boot / "uEnv.txt").unlink()
    done = box.run("stage_dtb; echo дальше")
    assert done.returncode == 0 and "дальше" in done.stdout and box.state() == []


# ----------------------------------------------- перенос во встроенную память


def test_box_id_comes_from_model_list(box: Box) -> None:
    done = box.run(f"box_id_for {BASE}; box_id_for {V2101}; box_id_for {Q2}; box_id_for нет.dtb; echo конец")
    assert done.stdout.split() == ["502", "506", "508", "конец"]


def test_system_running_from_internal_memory_is_recognised(box: Box) -> None:
    done = box.run(
        "on_internal && echo внутренняя || echo карта",
        MEDOSMOTR_ROOT_LABEL="ROOTFS_EMMC",
    )
    assert done.stdout.strip() == "внутренняя"
    done = box.run("on_internal && echo внутренняя || echo карта", MEDOSMOTR_ROOT_LABEL="ROOTFS")
    assert done.stdout.strip() == "карта"


def test_tree_sum_notices_one_changed_byte(box: Box, tmp_path: Path) -> None:
    first, second = tmp_path / "a", tmp_path / "b"
    for folder in (first, second):
        (folder / "lib").mkdir(parents=True)
        (folder / "lib" / "program.py").write_text("print('осмотр')\n")
        (folder / "version").write_text("1\n")
    same = box.run(f'[[ "$(tree_sum "{first}")" == "$(tree_sum "{second}")" ]] && echo равны')
    assert same.stdout.strip() == "равны"
    (second / "lib" / "program.py").write_text("print('осмотp')\n")
    differ = box.run(f'[[ "$(tree_sum "{first}")" == "$(tree_sum "{second}")" ]] || echo разные')
    assert differ.stdout.strip() == "разные"


# ------------------------------------------------------------------ настройки


def test_server_section_is_rewritten_and_rest_of_settings_kept(box: Box, tmp_path: Path) -> None:
    tomllib = pytest.importorskip("tomllib")
    target = tmp_path / "device.toml"
    shutil.copy(EXAMPLE, target)
    before = tomllib.loads(EXAMPLE.read_text(encoding="utf-8"))
    done = box.run(f'DEVICE_TOML="{target}"; write_server_section "https://medosmotr.test" "T-0077" "ключ-77"')
    assert done.returncode == 0, done.stderr
    after = tomllib.loads(target.read_text(encoding="utf-8"))
    assert after["server"] == {"url": "https://medosmotr.test", "serial": "T-0077", "key": "ключ-77"}
    before.pop("server")
    after.pop("server")
    assert after == before
    # Строки key и serial в других разделах (серийные номера приборов) не тронуты.
    assert 'serial = "5210500123"' in target.read_text(encoding="utf-8")


def test_stand_profile_gives_settings_the_program_accepts(box: Box, tmp_path: Path) -> None:
    from medosmotr_device import config

    target = tmp_path / "device.toml"
    done = box.run(f'DEVICE_TOML="{target}"; write_stand_config "http://10.0.2.2:8000" "T-0001" "ключ"')
    assert done.returncode == 0, done.stderr
    cfg = config.load(target)
    assert cfg.server_url == "http://10.0.2.2:8000"
    assert cfg.serial == "T-0001"


def test_time_is_taken_from_server_date_header(box: Box) -> None:
    if shutil.which("curl") is None:
        pytest.skip("нужен curl")
    import http.server
    import threading

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_HEAD(self) -> None:
            self.send_response(200)
            self.end_headers()

        def log_message(self, *args: object) -> None:
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        done = box.run(
            f'http_date "http://127.0.0.1:{server.server_port}/api/health"', NO_PROXY="127.0.0.1", no_proxy="127.0.0.1"
        )
    finally:
        server.shutdown()
    assert done.stdout.strip().endswith("GMT"), done.stdout
    # Формат годится команде date.
    check = subprocess.run(["date", "-u", "-d", done.stdout.strip(), "+%Y"], capture_output=True, text=True)
    assert check.returncode == 0 and check.stdout.strip().isdigit()


def test_card_folder_holds_program_settings_and_installer(tmp_path: Path) -> None:
    """make-card.sh --folder: папка для первого раздела карты собирается без root и без образа."""
    import tarfile

    conf = tmp_path / "card.conf"
    conf.write_text("SERVER_URL=https://medosmotr.example.ru\nDEVICE_SERIAL=T-0007\nDEVICE_KEY=k\n")
    folder = tmp_path / "medosmotr"
    done = subprocess.run(
        ["bash", str(SETUP.with_name("make-card.sh")), "--folder", str(folder), "--conf", str(conf)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert sorted(p.name for p in folder.iterdir()) == [
        "build-id",
        "card.conf",
        "medosmotr-card.service",
        "medosmotr.tar.gz",
        "setup.sh",
    ]
    assert (folder / "card.conf").read_text() == conf.read_text()
    assert (folder / "setup.sh").read_bytes() == SETUP.read_bytes()
    build_id = (folder / "build-id").read_text().strip()
    assert len(build_id) == 16 and all(c in "0123456789abcdef" for c in build_id)
    with tarfile.open(folder / "medosmotr.tar.gz") as archive:
        names = archive.getnames()
    # В архиве — программа терминала и файлы её установки; сервера, тестов и документов нет.
    assert "medosmotr/device/pyproject.toml" in names
    assert "medosmotr/deploy/device/install.sh" in names
    assert "medosmotr/deploy/device/card/setup.sh" in names
    assert not [n for n in names if n.startswith(("medosmotr/server", "medosmotr/tests", "medosmotr/docs"))]
    assert not [n for n in names if "__pycache__" in n or n.endswith(".pyc")]


def test_card_folder_carries_python_packages_for_the_box(tmp_path: Path) -> None:
    """С названной версией Python make-card.sh кладёт на карту пакеты Python под процессор приставки.

    Сам pip здесь подставной: тест проверяет, что его просят собрать пакет программы и скачать
    зависимости под aarch64 и нужную версию, а не ходит в интернет.
    """
    calls = tmp_path / "pip-calls.txt"
    fake = tmp_path / "python"
    fake.write_text(
        "#!/bin/bash\n"
        f'echo "$*" >>"{calls}"\n'
        'dir=""; prev=""\n'
        'for a in "$@"; do [[ $prev == --wheel-dir || $prev == --dest ]] && dir="$a"; prev="$a"; done\n'
        'case "$*" in\n'
        '    *"pip wheel"*) touch "$dir/medosmotr_device-0.1.0-py3-none-any.whl" ;;\n'
        '    *"pip download"*) touch "$dir/httpx-1.0-py3-none-any.whl" ;;\n'
        "esac\n"
    )
    fake.chmod(0o755)
    conf = tmp_path / "card.conf"
    conf.write_text("SERVER_URL=https://medosmotr.example.ru\n")
    folder = tmp_path / "medosmotr"
    command = ["bash", str(SETUP.with_name("make-card.sh")), "--folder", str(folder), "--conf", str(conf)]
    done = subprocess.run(
        [*command, "--python-version", "3.12"],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "PYTHON": str(fake)},
    )
    assert done.returncode == 0, done.stderr
    assert sorted(p.name for p in (folder / "wheels").iterdir()) == [
        "httpx-1.0-py3-none-any.whl",
        "medosmotr_device-0.1.0-py3-none-any.whl",
        "python-version",
    ]
    assert (folder / "wheels" / "python-version").read_text().strip() == "3.12"
    asked = calls.read_text()
    assert "manylinux2014_aarch64" in asked and "--python-version 3.12" in asked and "--only-binary=:all:" in asked
    assert "medosmotr_device-0.1.0-py3-none-any.whl[ble,i2c,serial]" in asked

    # --no-wheels: пакеты не кладутся, pip не вызывается.
    calls.unlink()
    plain = tmp_path / "plain"
    done = subprocess.run(
        ["bash", str(SETUP.with_name("make-card.sh")), "--folder", str(plain), "--conf", str(conf)]
        + ["--python-version", "3.12", "--no-wheels"],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "PYTHON": str(fake)},
    )
    assert done.returncode == 0, done.stderr
    assert not (plain / "wheels").exists() and not calls.exists()


def test_card_folder_without_pip_still_builds(tmp_path: Path) -> None:
    """Нет pip на компьютере или нет сети — карта собирается без пакетов Python, с предупреждением."""
    broken = tmp_path / "python"
    broken.write_text("#!/bin/bash\nexit 1\n")
    broken.chmod(0o755)
    conf = tmp_path / "card.conf"
    conf.write_text("SERVER_URL=https://medosmotr.example.ru\n")
    folder = tmp_path / "medosmotr"
    done = subprocess.run(
        ["bash", str(SETUP.with_name("make-card.sh")), "--folder", str(folder), "--conf", str(conf)]
        + ["--python-version", "3.12"],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "PYTHON": str(broken)},
    )
    assert done.returncode == 0, done.stderr
    assert "Приставка скачает их сама" in done.stdout
    assert not (folder / "wheels").exists()
    assert (folder / "medosmotr.tar.gz").exists()


def test_screen_waits_for_devices_and_restarts_when_card_reappears() -> None:
    """Экран стартует после опознания устройств, а запоздавшая видеокарта его перезапускает.

    На модели приставки экран оставался чёрным: сообщение «появилась видеокарта» приходило уже
    работающему композитору, он второй раз просил её у службы сеансов, и та отзывала выданную.
    """
    device = ROOT / "deploy" / "device"
    unit = (device / "medosmotr-kiosk.service").read_text(encoding="utf-8").splitlines()
    settle = unit.index("ExecStartPre=+-/usr/bin/udevadm settle --timeout=60")
    assert settle < unit.index("ExecStart=/usr/bin/cage -s -- /opt/medosmotr/kiosk-browser http://127.0.0.1:8090/")

    lines = (device / "medosmotr-kiosk.rules").read_text(encoding="utf-8").splitlines()
    rules = " ".join(line.rstrip("\\").strip() for line in lines if not line.startswith("#")).split(", ")
    # Только сама видеокарта: у разъёмов (card0-HDMI-A-1) другой DEVTYPE, у renderD128 — другое имя.
    assert rules == [
        'ACTION=="add"',
        'SUBSYSTEM=="drm"',
        'KERNEL=="card[0-9]*"',
        'ENV{DEVTYPE}=="drm_minor"',
        'RUN+="/usr/bin/systemctl --no-block try-restart medosmotr-kiosk.service"',
    ]
    install = (device / "install.sh").read_text(encoding="utf-8")
    assert 'install -m 0644 "$HERE/medosmotr-kiosk.rules" /etc/udev/rules.d/99-medosmotr-kiosk.rules' in install
    assert "udevadm control --reload" in install


def test_screen_service_browser_is_installed_and_falls_back(tmp_path: Path) -> None:
    """Служба экрана запускает /opt/medosmotr/kiosk-browser; его и окно браузера ставит install.sh.

    Сам выбор браузера: лежит рядом kiosk-view.py — запускается оно. Иначе — cog с адресом страницы,
    но только когда страница программы терминала ответила: экран стартует раньше программы.
    """
    device = ROOT / "deploy" / "device"
    unit = (device / "medosmotr-kiosk.service").read_text(encoding="utf-8")
    assert "ExecStart=/usr/bin/cage -s -- /opt/medosmotr/kiosk-browser http://127.0.0.1:8090/" in unit
    # Экран не ждёт программу терминала, но тянет её за собой.
    assert "After=systemd-user-sessions.service\n" in unit
    assert "Wants=medosmotr-device.service\n" in unit
    assert not re.search(r"^After=.*medosmotr-device", unit, re.MULTILINE)
    install = (device / "install.sh").read_text(encoding="utf-8")
    assert 'install -m 0755 "$HERE/kiosk-browser" "$PREFIX/kiosk-browser"' in install
    assert 'install -m 0644 "$HERE/kiosk-view.py" "$PREFIX/kiosk-view.py"' in install
    # Сначала пакеты для проверенного окна на WebKitGTK, cog — только если их нет.
    assert install.index("gir1.2-webkit2-4.1") < install.index("--no-install-recommends cog")
    compile((device / "kiosk-view.py").read_text(encoding="utf-8"), "kiosk-view.py", "exec")

    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    cog = fake_bin / "cog"
    cog.write_text('#!/bin/sh\necho "cog $*"\n')
    cog.chmod(0o755)
    env = {**os.environ, "PATH": f"{fake_bin}:{os.environ['PATH']}"}
    with socket.socket() as placeholder:
        placeholder.bind(("127.0.0.1", 0))
        port = placeholder.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"

    # Окно лежит рядом — запускается оно, хотя cog в системе есть, и программу оно ждёт само.
    with_view = tmp_path / "with-view"
    with_view.mkdir()
    shutil.copy(device / "kiosk-browser", with_view / "kiosk-browser")
    (with_view / "kiosk-view.py").write_text('import sys\nprint("view", sys.argv[1])\n', encoding="utf-8")
    ran = subprocess.run(
        ["sh", str(with_view / "kiosk-browser"), url], capture_output=True, text=True, env=env, timeout=20, check=True
    )
    assert ran.stdout.strip() == f"view {url}"

    # Окна нет — cog.
    without_view = tmp_path / "without-view"
    without_view.mkdir()
    shutil.copy(device / "kiosk-browser", without_view / "kiosk-browser")
    browser = subprocess.Popen(
        ["sh", str(without_view / "kiosk-browser"), url], stdout=subprocess.PIPE, text=True, env=env
    )

    class Page(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 — имя задаёт http.server
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_args: object) -> None:
            pass

    try:
        # Программа терминала ещё не отвечает — cog не запущен.
        with pytest.raises(subprocess.TimeoutExpired):
            browser.wait(timeout=1.5)
        page = http.server.HTTPServer(("127.0.0.1", port), Page)
        threading.Thread(target=page.serve_forever, daemon=True).start()
        try:
            assert browser.wait(timeout=20) == 0
        finally:
            page.shutdown()
            page.server_close()
        assert browser.stdout.read().strip() == f"cog {url}"
    finally:
        if browser.poll() is None:
            browser.kill()
