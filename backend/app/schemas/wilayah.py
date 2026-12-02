from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class WilayahBase(BaseModel):
    rt: str = Field(min_length=1, max_length=10)
    rw: str = Field(min_length=1, max_length=10)
    nama_ketua_rt: Optional[str] = Field(default=None, max_length=100)

    @field_validator("rt", "rw", mode="before")
    @classmethod
    def strip_area_code(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("nama_ketua_rt", mode="before")
    @classmethod
    def normalize_head_name(cls, value):
        return value.strip() or None if isinstance(value, str) else value


class WilayahCreate(WilayahBase):
    pass


class WilayahUpdate(BaseModel):
    rt: Optional[str] = Field(default=None, min_length=1, max_length=10)
    rw: Optional[str] = Field(default=None, min_length=1, max_length=10)
    nama_ketua_rt: Optional[str] = Field(default=None, max_length=100)
    is_active: Optional[bool] = None
    is_archived: Optional[bool] = None

    model_config = ConfigDict(extra="forbid")

    @field_validator("rt", "rw", mode="before")
    @classmethod
    def strip_area_code(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("nama_ketua_rt", mode="before")
    @classmethod
    def normalize_head_name(cls, value):
        return value.strip() or None if isinstance(value, str) else value


class WilayahResponse(WilayahBase):
    id_wilayah: int
    is_active: bool = True
    is_archived: bool = False

    model_config = ConfigDict(from_attributes=True)
