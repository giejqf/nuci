# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=babeld
NUCI_APP_TITLE:=NuCI app: Babeld
NUCI_APP_DEPENDS:=+babeld
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r2)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
