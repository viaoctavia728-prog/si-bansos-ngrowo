from pydantic import BaseModel, Field, field_validator


class PublicSiteSettingsUpdate(BaseModel):
    public_contact: str = Field(max_length=30)
    office_address: str = Field(min_length=2, max_length=255)
    office_hours: str = Field(min_length=2, max_length=120)

    @field_validator("public_contact", "office_address", "office_hours", mode="before")
    @classmethod
    def strip_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class StaffPortalPinUpdate(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_staff_pin: str = Field(min_length=4, max_length=64)

    @field_validator("new_staff_pin", mode="before")
    @classmethod
    def strip_pin(cls, value):
        return value.strip() if isinstance(value, str) else value


class BansosProgram(BaseModel):
    id: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=80)
    full_name: str = Field(min_length=2, max_length=120)
    icon: str = Field(default="volunteer_activism", max_length=40)
    is_active: bool = True

    @field_validator("id", "name", "full_name", "icon", mode="before")
    @classmethod
    def strip_program_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class BansosProgramsUpdate(BaseModel):
    programs: list[BansosProgram] = Field(min_length=1, max_length=100)
