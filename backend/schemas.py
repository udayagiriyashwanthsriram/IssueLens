from pydantic import BaseModel, Field


class IssueCreate(BaseModel):
    title: str = Field(min_length=5, max_length=140)
    description: str = Field(min_length=15, max_length=5000)


class StatusUpdate(BaseModel):
    status: str
    note: str = Field(default="", max_length=500)


class ActivityCreate(BaseModel):
    note: str = Field(min_length=2, max_length=500)
