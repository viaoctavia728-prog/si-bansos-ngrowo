from sqlalchemy import Boolean, Column, Integer, String
from sqlalchemy.orm import relationship

from app.db.base import Base


class WilayahNgrowo(Base):
    __tablename__ = "wilayah_ngrowo"

    id_wilayah = Column(Integer, primary_key=True, index=True)
    rt = Column(String(10), nullable=False)
    rw = Column(String(10), nullable=False)
    nama_ketua_rt = Column(String(100), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)

    users = relationship("User", back_populates="wilayah")
