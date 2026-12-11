"""Разбор ответов приборов и датчиков — без железа, по описаниям их протоколов."""

from __future__ import annotations

import math
import sys
from datetime import datetime
from pathlib import Path

import pytest

from medosmotr_device import hal, selfcheck
from medosmotr_device.config import from_dict
from medosmotr_device.hal import bp_ble, env_i2c, lookup, thermo_mlx90614
from medosmotr_device.hal.base import MeasureError


def sfloat_bytes(value: int, exponent: int = 0) -> bytes:
    return (((exponent & 0xF) << 12) | (value & 0x0FFF)).to_bytes(2, "little")


def bp_packet(
    systolic: int,
    diastolic: int,
    pulse: int | None = None,
    *,
    kpa: bool = False,
    stamp: tuple[int, int, int, int, int, int] | None = None,
    user: int | None = None,
    status: int | None = None,
) -> bytes:
    """Собрать характеристику Blood Pressure Measurement так, как её шлёт тонометр."""
    flags = (
        (0x01 if kpa else 0)
        | (0x02 if stamp else 0)
        | (0x04 if pulse is not None else 0)
        | (0x08 if user is not None else 0)
        | (0x10 if status is not None else 0)
    )
    packet = bytes([flags]) + sfloat_bytes(systolic) + sfloat_bytes(diastolic) + sfloat_bytes(0)
    if stamp:
        packet += stamp[0].to_bytes(2, "little") + bytes(stamp[1:])
    if pulse is not None:
        packet += sfloat_bytes(pulse)
    if user is not None:
        packet += bytes([user])
    if status is not None:
        packet += status.to_bytes(2, "little")
    return packet


# ----------------------------------------------------------------- тонометр


def test_sfloat_handles_exponent_sign_and_special_values():
    assert bp_ble.sfloat(0x0078) == 120
    assert bp_ble.sfloat(0xF4B0) == pytest.approx(120.0)  # 1200 × 10⁻¹
    assert bp_ble.sfloat(0x1005) == 50  # 5 × 10¹
    assert bp_ble.sfloat(0x0FFF) == -1  # мантисса со знаком
    assert math.isnan(bp_ble.sfloat(0x07FF))  # «не число» — прибор не смог измерить


def test_bp_packet_with_everything_is_parsed():
    packet = bp_packet(128, 82, 71, stamp=(2026, 12, 10, 8, 30, 15), user=1, status=0x0004)
    record = bp_ble.parse_measurement(packet)
    assert (record.systolic, record.diastolic, record.pulse) == (128, 82, 71)
    assert record.timestamp == datetime(2026, 12, 10, 8, 30, 15)
    assert record.user_id == 1
    assert record.irregular_pulse and not record.body_movement and not record.cuff_loose
    assert bp_ble.record_to_result(record) == {
        "systolic": 128,
        "diastolic": 82,
        "pulse": 71,
        "irregular_pulse": True,
    }


def test_bp_in_kilopascals_is_converted():
    record = bp_ble.parse_measurement(bp_packet(16, 11, 60, kpa=True))
    assert round(record.systolic) == 120 and round(record.diastolic) == 83


def test_bp_minimal_packet_and_unset_clock():
    record = bp_ble.parse_measurement(bp_packet(118, 76))
    assert record.pulse is None and record.timestamp is None
    # Часы тонометра не выставлены: месяц и день нулевые — это не ошибка пакета.
    record = bp_ble.parse_measurement(bp_packet(118, 76, 64, stamp=(0, 0, 0, 0, 0, 0)))
    assert record.timestamp is None and record.pulse == 64


@pytest.mark.parametrize("cut", [3, 8, 15])
def test_bp_truncated_packet_is_rejected(cut):
    packet = bp_packet(128, 82, 71, stamp=(2026, 12, 10, 8, 30, 15), status=0)
    with pytest.raises(ValueError):
        bp_ble.parse_measurement(packet[:cut])


def test_bp_problems_become_messages_for_the_person():
    moved = bp_ble.parse_measurement(bp_packet(128, 82, 71, status=0x0001))
    with pytest.raises(MeasureError) as caught:
        bp_ble.record_to_result(moved)
    assert caught.value.code == "bp_movement"

    loose = bp_ble.parse_measurement(bp_packet(128, 82, 71, status=0x0002))
    with pytest.raises(MeasureError) as caught:
        bp_ble.record_to_result(loose)
    assert caught.value.code == "bp_cuff"

    failed = bp_ble.parse_measurement(bytes([0x04]) + b"\xff\x07" * 3 + sfloat_bytes(70))
    with pytest.raises(MeasureError) as caught:
        bp_ble.record_to_result(failed)
    assert caught.value.code == "bp_error"

    with pytest.raises(MeasureError) as caught:
        bp_ble.record_to_result(bp_ble.parse_measurement(bp_packet(128, 82)))
    assert caught.value.code == "bp_no_pulse"


def test_latest_stored_record_is_picked():
    old = bp_ble.parse_measurement(bp_packet(150, 95, 80, stamp=(2026, 12, 9, 7, 0, 0)))
    new = bp_ble.parse_measurement(bp_packet(124, 80, 66, stamp=(2026, 12, 10, 7, 0, 0)))
    assert bp_ble.pick_latest([new, old]) is new
    # Без отметок времени верим порядку, в котором прибор отдал записи.
    first = bp_ble.parse_measurement(bp_packet(150, 95, 80))
    last = bp_ble.parse_measurement(bp_packet(124, 80, 66))
    assert bp_ble.pick_latest([first, last]) is last
    assert bp_ble.pick_latest([]) is None


# ---------------------------------------------------------------- термометр


def test_mlx90614_raw_value_to_celsius():
    assert thermo_mlx90614.raw_to_celsius(0x3AF7) == pytest.approx(28.75, abs=0.01)  # пример из описания датчика
    assert thermo_mlx90614.raw_to_celsius(15483) == pytest.approx(36.51, abs=0.01)
    with pytest.raises(ValueError):
        thermo_mlx90614.raw_to_celsius(0x8000)  # старший бит — датчик сообщил об ошибке


def test_thermometer_waits_for_a_steady_reading_of_skin():
    steady = [34.1, 34.2, 34.15, 34.2, 34.1, 34.2, 34.15, 34.2]
    assert thermo_mlx90614.stable_reading(steady) == pytest.approx(34.175)
    assert thermo_mlx90614.stable_reading(steady[:5]) is None, "мало отсчётов"
    assert thermo_mlx90614.stable_reading([*steady[:7], 35.0]) is None, "человек ещё подносит лоб"
    assert thermo_mlx90614.stable_reading([22.0] * 8) is None, "это стена, а не лоб"
    assert thermo_mlx90614.stable_reading([55.0] * 8) is None, "это чашка чая"
    # Прежние отсчёты не мешают, если последние установились.
    assert thermo_mlx90614.stable_reading([22.0, 25.0, 30.0, *steady]) == pytest.approx(34.175)


# ------------------------------------------------------- датчики помещения


def test_sht31_checksum_matches_the_datasheet_example():
    assert env_i2c.crc8(bytes([0xBE, 0xEF])) == 0x92


def test_sht31_reply_is_decoded():
    def reply(raw_t: int, raw_h: int) -> bytes:
        t, h = raw_t.to_bytes(2, "big"), raw_h.to_bytes(2, "big")
        return t + bytes([env_i2c.crc8(t)]) + h + bytes([env_i2c.crc8(h)])

    ambient, humidity = env_i2c.sht31_decode(reply(0x6666, 0x8000))
    assert ambient == pytest.approx(25.0, abs=0.01)
    assert humidity == pytest.approx(50.0, abs=0.01)
    ambient, humidity = env_i2c.sht31_decode(reply(0x0000, 0xFFFF))
    assert ambient == -45.0 and humidity == 100.0

    broken = bytearray(reply(0x6666, 0x8000))
    broken[1] ^= 0x01
    with pytest.raises(ValueError):
        env_i2c.sht31_decode(bytes(broken))
    with pytest.raises(ValueError):
        env_i2c.sht31_decode(b"\x00\x00")


def test_bh1750_reply_is_decoded():
    assert env_i2c.bh1750_lux(bytes([0x01, 0xE0])) == pytest.approx(400.0)
    assert env_i2c.bh1750_lux(bytes([0x00, 0x00])) == 0.0
    with pytest.raises(ValueError):
        env_i2c.bh1750_lux(b"\x01")


def test_case_switch_output():
    assert env_i2c.parse_switch("0\n", "0") is True
    assert env_i2c.parse_switch("1\n", "0") is False
    assert env_i2c.parse_switch("1", "1") is True
    assert env_i2c.parse_switch("", "0") is None
    assert env_i2c.parse_switch('"17"=active', "0") is None, "непонятный вывод — состояние неизвестно"


async def test_case_switch_is_read_through_a_command():
    """Концевик корпуса читается любой командой, печатающей 0 или 1."""
    for printed, closed in (("0", True), ("1", False)):
        sensor = env_i2c.I2cEnvironment(
            {
                "driver": "i2c",
                "sht31": 0,
                "bh1750": 0,
                "case_switch_cmd": [sys.executable, "-c", f"print({printed})"],
            }
        )
        assert await sensor.read() == {"case_closed": closed}
        assert await sensor.check() == (True, "")

    missing = env_i2c.I2cEnvironment(
        {"driver": "i2c", "sht31": 0, "bh1750": 0, "case_switch_cmd": ["/nonexistent/gpioget"]}
    )
    assert await missing.read() == {}
    ok, detail = await missing.check()
    assert not ok and "вскрытия корпуса" in detail


def test_i2c_bus_is_found_by_adapter_name(tmp_path):
    """Номер шины моста USB меняется от запуска к запуску — в настройках пишут её название."""
    for folder, name in (
        ("i2c-0", "DesignWare HDMI"),
        ("i2c-3", "MCP2221 usb-i2c bridge"),
        ("i2c-5", "CP2112 SMBus Bridge on hidraw1"),
    ):
        (tmp_path / folder).mkdir()
        (tmp_path / folder / "name").write_text(name + "\n")
    (tmp_path / "3-0044").mkdir()  # так выглядит в том же каталоге датчик на шине — это не шина

    assert lookup.i2c_bus_number("MCP2221", tmp_path) == 3
    assert lookup.i2c_bus_number("cp2112", tmp_path) == 5, "регистр букв не важен"
    assert lookup.i2c_bus_number(8, tmp_path) == 8, "число — это номер, искать нечего"
    assert lookup.i2c_bus_number("8", tmp_path) == 8
    with pytest.raises(FileNotFoundError, match="не найдена"):
        lookup.i2c_bus_number("FT260", tmp_path)
    with pytest.raises(OSError, match="нескольким"):
        lookup.i2c_bus_number("bridge", tmp_path)

    # После перестановки моста в другой порт ядро дало шине другой номер — название то же.
    (tmp_path / "i2c-3" / "name").write_text("Synopsys DesignWare I2C adapter\n")
    (tmp_path / "i2c-7").mkdir()
    (tmp_path / "i2c-7" / "name").write_text("MCP2221 usb-i2c bridge\n")
    assert lookup.i2c_bus_number("MCP2221", tmp_path) == 7


def test_gpio_chip_is_found_by_label(tmp_path):
    """В команде концевика «{gpiochip:название}» заменяется на имя устройства этой микросхемы."""
    labels = {"gpiochip0": "periphs-banks", "gpiochip1": "aobus-banks", "gpiochip2": "mcp2221_gpio"}
    for name in labels:
        (tmp_path / name).touch()
    (tmp_path / "gpiochip9").touch()  # устройство пропало, пока его опрашивали

    def read_label(path):
        if path.name not in labels:
            raise OSError("нет такого устройства")
        return labels[path.name]

    def chip(label):
        return lookup.gpio_chip_name(label, tmp_path, read_label)

    assert chip("mcp2221_gpio") == "gpiochip2"
    assert lookup.expand_command(["gpioget", "{gpiochip:mcp2221_gpio}", "0"], chip) == ["gpioget", "gpiochip2", "0"]
    assert lookup.expand_command(["gpioget", "-B", "pull-up", "gpiochip4", "11"], chip) == [
        "gpioget",
        "-B",
        "pull-up",
        "gpiochip4",
        "11",
    ], "команда без подстановки не меняется"
    with pytest.raises(FileNotFoundError, match="не найдена"):
        chip("cp2112_gpio")
    labels["gpiochip1"] = "mcp2221_gpio"
    with pytest.raises(OSError, match="несколько"):
        chip("mcp2221_gpio")


def test_gpio_chip_request_matches_kernel_header():
    """Номер запроса к ядру: _IOR(0xB4, 0x01, struct gpiochip_info), структура — 68 байт."""
    read, size, group, number = 2, lookup.CHIPINFO_SIZE, 0xB4, 0x01
    assert size == 32 + 32 + 4
    assert lookup.GPIO_GET_CHIPINFO_IOCTL == (read << 30) | (size << 16) | (group << 8) | number


async def test_missing_bridge_means_unknown_state_not_a_crash():
    """Мост отключён: шины и микросхемы с таким названием нет — датчики «не отвечают», программа жива."""
    sensor = env_i2c.I2cEnvironment(
        {
            "driver": "i2c",
            "bus": "такого-моста-нет",
            "bh1750": 0,
            "case_switch_cmd": ["gpioget", "{gpiochip:такой-микросхемы-нет}", "0"],
        }
    )
    assert await sensor.read() == {}
    ok, detail = await sensor.check()
    assert not ok
    assert "температуры и влажности" in detail and "вскрытия корпуса" in detail

    thermometer = thermo_mlx90614.Mlx90614({"driver": "mlx90614", "bus": "такого-моста-нет"})
    ok, detail = await thermometer.check()
    assert not ok and ("не найдена" in detail or "smbus2" in detail)


async def test_environment_is_built_from_settings():
    base = {"server": {"url": "http://x", "serial": "T", "key": "k"}}
    assert await hal.build_environment(from_dict(base)).read() == {}, "без раздела [environment] датчиков нет"

    sim = hal.build_environment(from_dict({**base, "environment": {"driver": "sim", "lux": 40, "case_closed": False}}))
    assert await sim.read() == {"ambient_c": 22.5, "humidity_pct": 45.0, "lux": 40.0, "case_closed": False}

    with pytest.raises(ValueError, match="неизвестный драйвер"):
        hal.build_environment(from_dict({**base, "environment": {"driver": "magic"}}))


# ------------------------------------------------------------ камера


async def test_camera_replaying_a_file_calls_itself_an_emulator(tmp_path: Path):
    from medosmotr_device.hal.camera_ffmpeg import FfmpegCamera

    real = FfmpegCamera({"driver": "ffmpeg", "source": "/dev/video0"})
    assert real.describe()["driver"] == "ffmpeg"
    assert "v4l2" in real.command(tmp_path / "v.mp4", tmp_path / "s.jpg")

    # Тестовая картинка и ролик из файла — не камера: серверу об этом сообщается.
    assert FfmpegCamera({"driver": "ffmpeg", "source": "test"}).describe()["driver"] == "sim"

    # Вместо ffmpeg в настройках — любая существующая программа: тест не зависит от того,
    # установлен ли ffmpeg на машине (на сборочной с Python 3.10 его нет).
    clip = tmp_path / "clip.webm"
    replay = FfmpegCamera({"driver": "ffmpeg", "source": f"file:{clip}", "ffmpeg": sys.executable})
    assert replay.describe()["driver"] == "sim"
    command = replay.command(tmp_path / "v.mp4", tmp_path / "s.jpg")
    at = command.index("-stream_loop")
    assert command[at : at + 4] == ["-stream_loop", "-1", "-i", str(clip)], "ролик крутится по кругу"
    assert "v4l2" not in command

    assert (await replay.check()) == (False, f"ролик {clip} не найден")
    clip.write_bytes(b"x")
    assert (await replay.check()) == (True, "")

    no_ffmpeg = FfmpegCamera({"driver": "ffmpeg", "source": f"file:{clip}", "ffmpeg": "нет-такой-программы"})
    assert (await no_ffmpeg.check()) == (False, "не установлен ffmpeg")


# ------------------------------------------------------------ самоконтроль


def test_software_checksum_changes_with_any_file(tmp_path: Path):
    (tmp_path / "pkg").mkdir()
    (tmp_path / "pkg" / "a.py").write_text("print(1)\n")
    (tmp_path / "pkg" / "b.py").write_text("print(2)\n")
    (tmp_path / "pkg" / "__pycache__").mkdir()
    (tmp_path / "pkg" / "__pycache__" / "a.cpython-312.pyc").write_bytes(b"cache")
    before = selfcheck.software_checksum(tmp_path / "pkg")
    assert len(before) == 64 and before == selfcheck.software_checksum(tmp_path / "pkg")

    (tmp_path / "pkg" / "__pycache__" / "b.cpython-312.pyc").write_bytes(b"cache")
    assert selfcheck.software_checksum(tmp_path / "pkg") == before, "кеш интерпретатора в сумму не входит"

    (tmp_path / "pkg" / "b.py").write_text("print(3)\n")
    changed = selfcheck.software_checksum(tmp_path / "pkg")
    assert changed != before

    (tmp_path / "pkg" / "b.py").rename(tmp_path / "pkg" / "c.py")
    assert selfcheck.software_checksum(tmp_path / "pkg") not in (before, changed), "имя файла тоже считается"

    # Сумма установленной программы терминала считается и не пуста.
    assert len(selfcheck.software_checksum()) == 64
