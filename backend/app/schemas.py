from datetime import datetime
import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

PHONE_RE = re.compile(r"^\+?[0-9\-\s]{7,20}$")


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=4, max_length=128)


class RegisterRequest(BaseModel):
    fname: str = Field(min_length=1, max_length=60)
    lname: str = Field(min_length=1, max_length=60)
    email: EmailStr
    phone_no: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=6, max_length=128)
    role: Literal["EV_USER", "OPERATOR"] = "EV_USER"

    @field_validator("phone_no")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        if not PHONE_RE.match(v.strip()):
            raise ValueError("Invalid phone number format (use 7-20 digits, optional +, -, spaces).")
        return v.strip()


class UserCreate(BaseModel):
    fname: str = Field(min_length=1, max_length=60)
    lname: str = Field(min_length=1, max_length=60)
    email: EmailStr
    phone_numbers: List[str] = Field(default_factory=list)

    @field_validator("phone_numbers")
    @classmethod
    def validate_phones(cls, phones: List[str]) -> List[str]:
        cleaned = []
        for p in phones:
            p = p.strip()
            if not p:
                continue
            if not PHONE_RE.match(p):
                raise ValueError(f"Invalid phone number: {p}")
            cleaned.append(p)
        return cleaned


class UserUpdate(BaseModel):
    fname: str = Field(min_length=1, max_length=60)
    lname: str = Field(min_length=1, max_length=60)
    email: EmailStr


class PhoneCreate(BaseModel):
    phone_no: str = Field(min_length=7, max_length=20)

    @field_validator("phone_no")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        if not PHONE_RE.match(v.strip()):
            raise ValueError("Invalid phone number format.")
        return v.strip()


class VehicleCreate(BaseModel):
    license_plate: str = Field(min_length=4, max_length=25)
    make_model: str = Field(min_length=1, max_length=100)
    battery_cap_kwh: float = Field(gt=0, le=500)
    connector_type: Literal["CCS2", "CHAdeMO", "Type 2", "GB/T", "NACS"]
    user_id: int = Field(gt=0)


class StationCreate(BaseModel):
    station_name: str = Field(min_length=1, max_length=120)
    location: str = Field(min_length=1, max_length=200)
    forecast_load_kw: float = Field(default=0.0, ge=0)


class ChargerCreate(BaseModel):
    hardware_model: str = Field(min_length=1, max_length=100)
    max_power_kw: float = Field(gt=0, le=1000)
    status: Literal["Available", "Occupied", "Reserved", "Faulty", "Maintenance"] = "Available"
    failure_prob_score: float = Field(default=0.0, ge=0.0, le=1.0)
    station_id: int = Field(gt=0)


class ChargerStatusUpdate(BaseModel):
    status: Literal["Available", "Occupied", "Reserved", "Faulty", "Maintenance"]
    failure_prob_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class ReservationCreate(BaseModel):
    user_id: int = Field(gt=0)
    charger_id: int = Field(gt=0)
    start_time: datetime
    end_time: datetime

    @model_validator(mode="after")
    def check_time_order(self) -> "ReservationCreate":
        if self.end_time <= self.start_time:
            raise ValueError("End Time must be strictly later than Start Time.")
        return self


class SessionStart(BaseModel):
    vehicle_id: int = Field(gt=0)
    charger_id: int = Field(gt=0)
    start_time: Optional[datetime] = None
    is_simulated: bool = True
    reservation_id: Optional[int] = Field(default=None, gt=0)


class SessionClose(BaseModel):
    end_time: Optional[datetime] = None
    units_consumed_kwh: Optional[float] = Field(default=None, ge=0)
    rate_per_kwh: Optional[float] = Field(default=None, gt=0)
    payment_method: Literal["UPI", "Credit Card", "Debit Card", "Wallet", "RFID"] = "UPI"
    payment_status: Literal["Pending", "Completed", "Failed", "Refunded"] = "Completed"


class PaymentCreate(BaseModel):
    session_id: int = Field(gt=0)
    amount: float = Field(ge=0)
    payment_method: Literal["UPI", "Credit Card", "Debit Card", "Wallet", "RFID"]
    payment_status: Literal["Pending", "Completed", "Failed", "Refunded"] = "Completed"


class TelemetryCreate(BaseModel):
    charger_id: int = Field(gt=0)
    session_id: Optional[int] = Field(default=None, gt=0)
    recorded_at: Optional[datetime] = None
    sensor_payload_jsonb: Dict[str, Any]
    is_anomaly_flag: bool = False


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    history: List[Dict[str, str]] = Field(default_factory=list)
